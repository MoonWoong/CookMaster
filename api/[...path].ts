import { GoogleGenAI } from '@google/genai';
import { formatDateLocal } from '../src/utils/shelfLife.js';
import {
  FallbackIngredient,
  attachDesiredDish,
  attachMealKitPairing,
  buildChefSystemInstruction,
  ensureDesiredDish,
  ensureParsedIngredientsHaveExpiry,
  generateSmartChefFallback,
  parseImagePayload,
  sanitizeRecipesAgainstInventory,
} from '../src/utils/chefFallback.js';

/** Vercel Serverless Function: /api/* (health, analyze-fridge, generate-ingredient-image, tts) */

function sendJson(res: any, status: number, data: any) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: any): Promise<any> {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim().startsWith('{')) {
    try {
      return JSON.parse(req.body);
    } catch {
      /* fall through */
    }
  }
  const chunks: any[] = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

const getAIClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
};

async function handleAnalyze(body: any, res: any) {
  try {
    const {
      text,
      imageBase64,
      mimeType,
      mainIngredients,
      currentIngredients,
      mode,
      desiredDish,
      pairingOffset,
      variation,
      excludeTitles,
      seed,
    } = body;
    const recipeVariation = Number(variation) || 0;
    const varietySeed = Number(seed) || 0;
    const avoidTitles: string[] = Array.isArray(excludeTitles)
      ? excludeTitles.filter((t: any) => typeof t === 'string').slice(0, 24)
      : [];
    const isExtractMode = mode === 'extract';
    const wantedDish =
      !isExtractMode && typeof desiredDish === 'string' ? desiredDish.trim() : '';
    const todayStr = formatDateLocal(new Date());

    const inventoryList: FallbackIngredient[] | null =
      Array.isArray(currentIngredients) && currentIngredients.length > 0
        ? currentIngredients
        : null;

    const parsedImage = parseImagePayload(imageBase64, mimeType);
    const combinedContext = [text, parsedImage.extractedText].filter(Boolean).join('\n');
    const mainDirective =
      Array.isArray(mainIngredients) && mainIngredients.length > 0
        ? `\n[★ 중요: 사용자가 지정한 메인 식재료: ${mainIngredients.join(', ')}]\n반드시 지정된 메인 식재료(${mainIngredients.join(', ')})를 주인공으로 삼아 맛있는 요리 레시피를 제안하세요.`
        : '';

    const dishDirective =
      wantedDish && !isExtractMode
        ? `\n\n[★ 사용자가 지금 먹고 싶어 하는 음식: "${wantedDish}" ★]
- recipes.dishRecipe에 반드시 "${wantedDish}" 레시피를 작성하세요. 다른 음식으로 바꾸지 마세요.
- 냉장고 보유 재료를 최대한 활용하고, 없는 재료는 보유 재료로 대체(substitutions)하거나 부족 재료(missingIngredientsToBuy)로 나누세요.
- steps에는 실제 보유·대체 재료 이름을 넣어 4~6단계로 구체적으로 쓰세요.`
        : '';

    const extractDirective = isExtractMode
      ? `\n\n[★ 신규 등록 추출 모드 ★]
- parsedIngredients 배열에는 오직 사용자가 지금 입력한 텍스트/음성 메모나 사진 속 신규 식재료들만 추출해 주세요(기존 냉장고 보유 목록을 중복 복사하지 마세요).
- 날짜가 적혀 있지 않은 품목도 오늘(${todayStr}) 기준으로 품목 특성에 맞는 예상 소비기한(YYYY-MM-DD)을 반드시 자동으로 채워주세요.`
      : '';

    // If current registered ingredients exist, construct a strict inventory list directive
    let inventoryDirective = '';
    if (!isExtractMode && inventoryList && inventoryList.length > 0) {
      const itemsFormatted = inventoryList
        .map(
          (i) =>
            `- ${i.name} (수량: ${i.quantity || '1개'}, 유통기한/보관일: ${i.expiryDate || '정보 없음'}, 상태: ${i.status || '확인 필요'}, 구분: ${i.itemType === 'side_dish' ? '반찬' : '식재료'})`
        )
        .join('\n');

      inventoryDirective = `\n\n[★ 사용자의 실제 냉장고 보유 식재료 목록 (총 ${inventoryList.length}개) ★]\n${itemsFormatted}\n
[★ 엄격 준수 규칙 - 식재료 임의 날조 절대 금지 ★]
1. 위 보유 식재료 목록에 존재하지 않는 재료(예: 콩나물이 없는데 콩나물 요리를 추천하거나, 콩나물을 usedExpiringIngredients에 넣는 행위)를 절대로 '유통기한 임박 레시피(urgentRecipe)'의 구출 재료(usedExpiringIngredients)나 주재료로 날조하지 마세요!
2. '유통기한 임박 레시피(urgentRecipe)'는 반드시 사용자의 실제 재고 중 유통기한이 가장 임박하거나 지난 재료(또는 사용자가 지정한 메인 재료)만을 최우선 구출 재료(usedExpiringIngredients)로 지정해야 합니다.
3. 기본 양념(소금, 간장, 참기름, 식용유, 설탕, 고춧가루, 다진 마늘, 밥 등)을 제외한 모든 새로운 재료는 오직 '확장 레시피(expansionRecipes)'의 '추가 구매 필요 재료(missingIngredientsToBuy)'나 '쇼핑 리스트(shoppingList)'에만 위치해야 합니다.
4. 사용자의 실제 재고(${inventoryList.map((i) => i.name).join(', ')})만을 바탕으로 최고의 레시피를 제안하세요.
5. 보유 목록에 샌드위치·칼국수·파스타·만두·피자·돈까스·볶음밥·떡볶이·찌개 같은 '완제품/밀키트'가 있으면 일반 요리 주재료로 볶거나 끓이지 말고, 포장대로 데워 먹는 품목으로만 다루세요. 이 품목의 곁들임 사이드 조합은 별도 카드로 표시됩니다.`;
    }

    // Gemini 연결 시에도 매번 다른 메뉴가 나오도록 이번 추천의 '변주'를 지시한다.
    const varietyStyles = [
      '담백한 구이·조림',
      '얼큰한 국물·찌개',
      '간단한 덮밥·볶음밥',
      '새콤한 무침·샐러드',
      '든든한 전골·볶음',
      '고소한 버터·간장 풍미',
    ];
    const styleHint =
      varietyStyles[
        Math.abs(recipeVariation * 7 + varietySeed + (isExtractMode ? 1 : 0)) % varietyStyles.length
      ];
    const varietyDirective = isExtractMode
      ? ''
      : `\n\n[★ 이번 추천 변주 ★]\n- 이번에는 '${styleHint}' 쪽으로 메뉴를 구성해 주세요.\n- 최근에 추천한 메뉴(${avoidTitles.length ? avoidTitles.join(', ') : '없음'})와 겹치지 않게 서로 다른 요리를 제안하세요.`;

    const ai = getAIClient();
    if (!ai) {
      console.warn('GEMINI_API_KEY not found. Using intelligent chef fallback.');
      const fallback = generateSmartChefFallback(
        text,
        parsedImage.extractedText,
        mainIngredients,
        inventoryList || undefined,
        isExtractMode ? 'extract' : 'recommend',
        recipeVariation,
        avoidTitles,
        varietySeed
      );
      attachDesiredDish(fallback, wantedDish, inventoryList);
      attachMealKitPairing(fallback, inventoryList, Number(pairingOffset) || 0);
      return sendJson(res, 200, { success: true, data: fallback });
    }

    const contents: any[] = [];

    if (parsedImage.inlineData) {
      contents.push({
        inlineData: parsedImage.inlineData,
      });
      contents.push({
        text: `다음 냉장고 내부 또는 영수증 사진을 정밀 분석해주세요. 
식재료 이름과 추정 유통기한/상태를 파악하고, 유통기한 임박 레시피, 남은 재료 대체 레시피, 확장 레시피 및 쇼핑 리스트를 도출하세요.${mainDirective}${dishDirective}${extractDirective}${inventoryDirective}${varietyDirective}
사용자 추가 메모: ${combinedContext || '없음'}`,
      });
    } else {
      contents.push({
        text: `다음 냉장고 보관 식재료 텍스트(또는 음성 메모)를 정밀 분석해주세요:
"${combinedContext || '냉장고 재료'}"${mainDirective}${dishDirective}${extractDirective}${inventoryDirective}${varietyDirective}

식재료 이름, 수량, 유통기한(날짜 미입력 항목은 오늘 ${todayStr} 기준 품목별 예상 소비기한 자동 지정)을 파악하고, 3가지 핵심 레시피와 쇼핑 리스트를 도출하세요.`,
      });
    }

    // Wrap in Promise.race with a generous 18-second timeout to allow complete recipe generation
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Gemini API timeout - using smart chef engine')), 18000)
    );

    const geminiCall = ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: { parts: contents },
      config: {
        systemInstruction: buildChefSystemInstruction(todayStr),
        responseMimeType: 'application/json',
        temperature: 0.7,
      },
    });

    const response = await Promise.race([geminiCall, timeoutPromise]);
    const outputText = response.text || '';
    let parsed: any;

    try {
      // Clean up markdown fences if present
      const cleaned = outputText
        .replace(/```json/gi, '')
        .replace(/```/g, '')
        .trim();
      parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed?.parsedIngredients)) {
        parsed.parsedIngredients = ensureParsedIngredientsHaveExpiry(parsed.parsedIngredients);
      }
      if (parsed?.recipes && !isExtractMode) {
        parsed.recipes = sanitizeRecipesAgainstInventory(parsed.recipes, inventoryList);
        ensureDesiredDish(parsed, wantedDish, inventoryList);
      }
    } catch (parseErr) {
      console.error('Failed to parse model JSON:', parseErr, outputText);
      parsed = generateSmartChefFallback(
        text,
        parsedImage.extractedText,
        mainIngredients,
        inventoryList || undefined,
        isExtractMode ? 'extract' : 'recommend',
        recipeVariation,
        avoidTitles,
        varietySeed
      );
    }
    attachDesiredDish(parsed, wantedDish, inventoryList);
    if (!isExtractMode) attachMealKitPairing(parsed, inventoryList, Number(pairingOffset) || 0);

    return sendJson(res, 200, { success: true, data: parsed });
  } catch (err: any) {
    console.warn('Handling request with smart chef engine fallback:', err?.message || err);
    const parsedImage = parseImagePayload(body?.imageBase64, body?.mimeType);
    const fallback = generateSmartChefFallback(
      body?.text,
      parsedImage.extractedText,
      body?.mainIngredients,
      body?.currentIngredients,
      body?.mode === 'extract' ? 'extract' : 'recommend',
      Number(body?.variation) || 0,
      Array.isArray(body?.excludeTitles)
        ? body.excludeTitles.filter((t: any) => typeof t === 'string').slice(0, 24)
        : [],
      Number(body?.seed) || 0
    );
    attachDesiredDish(fallback, body?.desiredDish, body?.currentIngredients);
    attachMealKitPairing(fallback, body?.currentIngredients, Number(body?.pairingOffset) || 0);
    return sendJson(res, 200, {
      success: true,
      data: fallback,
      note: '스마트 셰프 레시피 엔진이 즉시 가동되었습니다.',
    });
  }
}

async function handleImage(body: any, res: any) {
  try {
    const { ingredientName } = body;
    if (!ingredientName) {
      return sendJson(res, 400, { error: 'ingredientName is required' });
    }

    const ai = getAIClient();
    if (!ai) {
      return sendJson(res, 200, { success: true, imageUrl: null });
    }

    const prompt = `A charming, stylized, illustrative culinary illustration of food ingredient "${ingredientName}". Cute storybook vector and watercolor art style, cozy kitchen aesthetic, isolated on a clean soft cream background, studio lighting, appetizing and whimsical food sticker, vibrant colors, high quality.`;

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Image generation timeout')), 4500)
    );

    const callPromise = ai.models.generateContent({
      model: 'gemini-3.1-flash-lite-image',
      contents: {
        parts: [{ text: prompt }],
      },
      config: {
        imageConfig: {
          aspectRatio: '1:1',
        },
      },
    });

    const response = await Promise.race([callPromise, timeoutPromise]);
    let base64Data: string | null = null;

    if (response?.candidates?.[0]?.content?.parts) {
      for (const part of response.candidates[0].content.parts) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType || 'image/png';
          base64Data = `data:${mime};base64,${part.inlineData.data}`;
          break;
        }
      }
    }

    return sendJson(res, 200, { success: true, imageUrl: base64Data });
  } catch (err: any) {
    console.warn('Image generation fallback used:', err?.message || err);
    return sendJson(res, 200, { success: true, imageUrl: null });
  }
}

async function handleTts(body: any, res: any) {
  try {
    const { text, voiceName = 'Kore' } = body;
    if (!text) {
      return sendJson(res, 400, { error: 'Text is required for TTS' });
    }

    const ai = getAIClient();
    if (!ai) {
      return sendJson(res, 503, { error: 'AI Client unavailable' });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `친절하고 명쾌한 한국인 셰프 어조로 말해주세요: ${text}`,
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voiceName as any },
          },
        },
      },
    });

    const base64Audio =
      response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

    if (!base64Audio) {
      return sendJson(res, 500, { error: 'Audio generation failed' });
    }

    return sendJson(res, 200, { success: true, audioBase64: base64Audio });
  } catch (err: any) {
    console.error('TTS error:', err);
    return sendJson(res, 500, { error: err.message || 'TTS failed' });
  }
}

export default async function handler(req: any, res: any) {
  const path = String(req.url || '').split('?')[0].replace(/\/$/, '');
  try {
    if (path.endsWith('/api/health') || path.endsWith('/health')) {
      return sendJson(res, 200, {
        ok: true,
        runtime: 'vercel',
        hasGeminiKey: !!process.env.GEMINI_API_KEY,
        today: formatDateLocal(new Date()),
        routes: ['/api/health', '/api/analyze-fridge', '/api/generate-ingredient-image', '/api/tts'],
      });
    }

    const body = await readJsonBody(req);

    if (path.endsWith('/api/analyze-fridge')) return await handleAnalyze(body, res);
    if (path.endsWith('/api/generate-ingredient-image')) return await handleImage(body, res);
    if (path.endsWith('/api/tts')) return await handleTts(body, res);

    return sendJson(res, 404, { error: 'Unknown API route', path });
  } catch (error: any) {
    console.error('API error:', error);
    return sendJson(res, 500, { error: String(error?.message || error) });
  }
}

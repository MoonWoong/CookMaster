#!/usr/bin/env python3
"""src/utils/realRecipes.ts 를 api/[...path].ts 안의 인라인 블록으로 동기화한다."""
import re, pathlib

root = pathlib.Path(__file__).parent
mod = (root / 'src/utils/realRecipes.ts').read_text()
inline = mod.replace('export type ', 'type ').replace('export interface ', 'interface ')
inline = inline.replace('export const ', 'const ').replace('export function ', 'function ')
assert 'export ' not in inline

START = '/* === INLINE realRecipes START (자동 생성: sync-api-inline.py) === */'
END = '/* === INLINE realRecipes END === */'
block = f"{START}\n{inline}\n{END}\n\n"

p = root / 'api/[...path].ts'
src = p.read_text()
if START in src:
    src = re.sub(re.escape(START) + r'.*?' + re.escape(END) + r'\n\n', lambda _m: block, src, flags=re.S)
else:
    # 첫 삽입: 기존 '// Smart fallback generator' 앞에 넣는다
    anchor = '// Smart fallback generator'
    i = src.index(anchor)
    src = src[:i] + block + src[i:]
p.write_text(src)
print('synced', len(inline), 'chars')

"""Rewrites the passes of an ArtCNN shader so that they need no shared memory.

    python convert.py <original.glsl> <new.glsl>

The original loads the surroundings of a whole group of pixels into shared memory and then works on every pixel of
the group. Windows needs very long to compile that. Here every pixel loads its own surroundings. The numbers of the
network do not change.
"""
import re
import sys

source, target = sys.argv[1:3]
with open(source, encoding='utf8') as file:
    head, *passes = re.split(r'(?=^//!DESC)', file.read(), flags=re.M)

result = [head]
for text in passes:
    if 'shared ' not in text:
        result.append(text)
        continue

    # How the original fills each part of the shared memory, and how far apart the pixels are in the texture.
    loads = {int(part): code for part, code in re.findall(r'^\s*inp\[(\d+)\]\[y\]\[x\] = (.*);$', text, re.M)}
    scale = re.search(r'const ivec2 input_base = \(base \+ ivec2\(x,y\) - offset\) \* (ivec2\(\d+, \d+\));', text)[1]

    # Everything up to the barrier only fills the shared memory.
    start = text.index('const ivec2 ksize')
    end = text.index('    barrier();\n') + len('    barrier();\n')
    text = text[:start] + 'void hook() {\n    const ivec2 center = ivec2(gl_GlobalInvocationID);\n' + text[end:]

    def load(match):
        part, y, x = (int(number) for number in match.groups())
        place = f'(center + ivec2({x - 1}, {y - 1})) * {scale}'
        return '= ' + loads[part].replace('input_base', place) + ';'

    text, count = re.subn(r'= inp\[(\d+)\]\[local_xy\.y \+ (\d)\]\[local_xy\.x \+ (\d)\];', load, text)
    assert count and 'inp[' not in text and 'local_xy' not in text, 'this pass looks different: ' + text[:80]
    result.append(text)

# The original starts at 1.3 times the size. Full HD in a maximized window of a 1440p screen needs a little less.
result, count = re.subn(r' / 1\.3 >', ' / 1.2 >', ''.join(result))
assert count, 'no size to start at'

with open(target, 'w', encoding='utf8', newline='\n') as file:
    file.write(result)

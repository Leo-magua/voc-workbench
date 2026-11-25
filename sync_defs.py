# -*- coding: utf-8 -*-
"""把 elink 云文档（问题定义唯一编辑源）同步成本地 definitions.json（工作台快照）。

云文档只承载「通用判定口径 + 子场景定义 + owner」，是权威编辑源；
本地 pc_voc/def_clues.json 承载 source_tags / 线索（第一层预筛 + 第二层补提线索），
是「现成判定知识」的落点。两者合并成 definitions.json，工作台每轮读这份快照，
入队窗口持有快照、可回放对照。

用法：python sync_defs.py
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DEFS_OUT = ROOT / 'pc_voc' / 'definitions_live.json'
CLUES = ROOT / 'pc_voc' / 'def_clues.json'
ELINK_CLI = os.environ.get('ELINK_CLI', 'elink-cli')
DOCS_FILE = ROOT / 'pc_voc' / 'definition_docs.json'


def elink_fetch_doc(doc):
    r = subprocess.run([ELINK_CLI, 'docs', '+fetch', '--doc', doc, '--as-markdown'],
                       capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=120)
    d = json.loads(r.stdout)
    return d['data']['content']


def parse_def(content):
    """解析问题定义文档 → (common, scenes)。与 distill.py 同口径。"""
    lines = content.split('\n')
    common, scenes, cur = {}, [], None
    for i, line in enumerate(lines):
        line = line.strip()
        if not line:
            continue
        m = re.match(r'^[-—]?\s*(命中|排除|硬证据|owner|定义)[:：]\s*(.*)', line)
        if m:
            k, v = m.group(1), m.group(2).strip()
            if k in ('命中', '排除', '硬证据'):
                common[k] = v
            elif k == 'owner' and cur is not None:
                cur['owner'] = v
            elif k == '定义' and cur is not None:
                cur['定义'] = v
            continue
        nxt = lines[i + 1].strip() if i + 1 < len(lines) else ''
        if re.match(r'^[-—]?\s*owner[:：]', nxt):
            cur = {'name': line, 'owner': '', '定义': ''}
            scenes.append(cur)
    return common, scenes


def main():
    clues = json.loads(CLUES.read_text(encoding='utf-8'))
    rules = []
    for entry in json.loads(DOCS_FILE.read_text(encoding='utf-8')):
        group, slug = entry['group'], entry['slug']
        common, scenes = parse_def(elink_fetch_doc(entry['doc']))
        group_clues = clues.get(group, {})
        source_tags = group_clues.get('source_tags', [])
        clues_common = group_clues.get('clues_common', [])
        scene_map = group_clues.get('scenes', {})
        for i, scene in enumerate(scenes):
            name = scene['name']
            scene_clues = scene_map.get(name)
            if scene_clues is None:
                base = re.sub(r'（[^）]*）', '', name).strip()
                scene_clues = scene_map.get(base, [])
            if scene_clues is None:
                print(f'  [warn] 线索映射缺场景「{name}」，用空线索', file=sys.stderr)
                scene_clues = []
            rules.append({
                'id': f'{slug}_{i:02d}',
                'label': name,
                'owner': scene.get('owner', ''),
                'group': group,
                'source_tags': source_tags,
                'clues': clues_common + list(scene_clues),
                'description': scene.get('定义', ''),
                'common': common,
            })
        print(f'{group}: {len(scenes)} 场景, common 口径 {list(common.keys())}')
    config = {'version': 'PC-v1', 'rules': rules}
    DEFS_OUT.write_text(json.dumps(config, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'已写 {DEFS_OUT}（{len(rules)} 条规则）')


if __name__ == '__main__':
    main()

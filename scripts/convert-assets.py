#!/usr/bin/env python3
"""Convert CC0 Quaternius OBJ/MTL models into compact JSON meshes for IRONVEIL.

Source packs (both CC0 1.0):
  - Ultimate Gun Pack:    https://opengameart.org/content/low-poly-guns-pack
  - Ultimate Nature Pack: https://opengameart.org/content/low-poly-nature-pack-1

Usage:
  python3 scripts/convert-assets.py --packs /tmp/ironveil-packs [--preview]

The game does not load OBJ files at runtime. This script bakes flat-shaded
triangle soups (positions in metres + material names) into public/assets/models.
"""
from __future__ import annotations

import argparse
import json
import math
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'assets' / 'models'

GUNS = {
    # First-person weapons (normalised: muzzle -Z, up +Y, origin at bounds centre).
    'mk18': ('AssaultRifle2_2', 0.82),
    'mp5': ('SubmachineGun_2', 0.64),
    'm249': ('AssaultRifle2_1', 0.98),
    'm40': ('SniperRifle_1', 1.12),
    'm9': ('Pistol_4', 0.22),
}

GUNS_PREVIEW = [
    'AssaultRifle_1', 'AssaultRifle_2', 'AssaultRifle_3', 'AssaultRifle_4', 'AssaultRifle_5',
    'AssaultRifle2_1', 'AssaultRifle2_2', 'AssaultRifle2_3', 'AssaultRifle2_4',
    'SubmachineGun_1', 'SubmachineGun_2', 'SubmachineGun_3', 'SubmachineGun_4', 'SubmachineGun_5',
    'SniperRifle_1', 'SniperRifle_2', 'SniperRifle_3', 'SniperRifle_4', 'SniperRifle_5', 'SniperRifle_6',
    'Pistol_1', 'Pistol_2', 'Pistol_3', 'Pistol_4', 'Pistol_5', 'Pistol_6', 'Bullpup_1',
]

FLORA = [
    'PineTree_5', 'BirchTree_Dead_2', 'Rock_1', 'Rock_2', 'Rock_3', 'Rock_4', 'Rock_5',
    'Rock_Moss_2', 'Bush_2', 'Grass_Short', 'Grass_2', 'Wheat', 'TreeStump', 'WoodLog',
]

# Empty Variation suffix (e.g. Green.001) so material names collapse cleanly.
def clean_mat(name: str) -> str:
    return name.split('.')[0]


def read_mtl(path: Path) -> dict[str, tuple[float, float, float]]:
    colors: dict[str, tuple[float, float, float]] = {}
    current = None
    if not path.exists():
        return colors
    for line in path.read_text(errors='ignore').splitlines():
        if line.startswith('newmtl '):
            current = clean_mat(line.split(None, 1)[1].strip())
        elif line.startswith('Kd ') and current:
            parts = line.split()
            colors[current] = (float(parts[1]), float(parts[2]), float(parts[3]))
    return colors


def kd_to_hex(kd: tuple[float, float, float]) -> str:
    # MTL Kd values are linear; convert to sRGB and lift a little for readability.
    r, g, b = (min(1.0, max(0.0, (v ** (1 / 2.2)) * 1.35)) for v in kd)
    return '#%02x%02x%02x' % (round(r * 255), round(g * 255), round(b * 255))


def read_obj(path: Path):
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[str, int, int, int]] = []
    current = 'default'
    for line in path.read_text(errors='ignore').splitlines():
        if line.startswith('v '):
            p = line.split()
            verts.append((float(p[1]), float(p[2]), float(p[3])))
        elif line.startswith('usemtl '):
            current = clean_mat(line.split(None, 1)[1].strip())
        elif line.startswith('f '):
            idx = [int(t.split('/')[0]) - 1 for t in line.split()[1:]]
            # Triangulate n-gons as a fan (all Quaternius faces are convex).
            for i in range(1, len(idx) - 1):
                faces.append((current, idx[0], idx[i], idx[i + 1]))
    return verts, faces


def bake_mesh(verts, faces, colors, transform, digits=4):
    mats: list[str] = []
    palette: dict[str, str] = {}
    mat_idx: list[int] = []
    positions: list[float] = []
    for mat, a, b, c in faces:
        if mat not in palette:
            palette[mat] = kd_to_hex(colors.get(mat, (0.25, 0.25, 0.25)))
            mats.append(mat)
        mat_idx.append(mats.index(mat))
        for vi in (a, b, c):
            x, y, z = transform(*verts[vi])
            positions.extend((round(x, digits), round(y, digits), round(z, digits)))
    return {
        'triangles': len(faces),
        'materials': mats,
        'palette': palette,
        'positions': positions,
        'mat': mat_idx,
    }


def gun_record(obj_path: Path, target_length: float) -> dict:
    verts, faces = read_obj(obj_path)
    colors = read_mtl(obj_path.with_suffix('.mtl'))
    xs = [v[0] for v in verts]
    ys = [v[1] for v in verts]
    zs = [v[2] for v in verts]
    length = max(xs) - min(xs)
    k = target_length / length
    cx = (max(xs) + min(xs)) * 0.5
    cy = (max(ys) + min(ys)) * 0.5
    cz = (max(zs) + min(zs)) * 0.5

    # Rotate +90 deg around Y so the muzzle (+X in the pack) points to -Z.
    def transform(x, y, z):
        return ((z - cz) * k, (y - cy) * k, -(x - cx) * k)

    mesh = bake_mesh(verts, faces, colors, transform, digits=4)
    mesh['halfExtents'] = [
        round((max(zs) - min(zs)) * 0.5 * k, 4),
        round((max(ys) - min(ys)) * 0.5 * k, 4),
        round(target_length * 0.5, 4),
    ]
    mesh['name'] = obj_path.stem
    return mesh


def flora_record(obj_path: Path) -> dict:
    verts, faces = read_obj(obj_path)
    colors = read_mtl(obj_path.with_suffix('.mtl'))
    xs = [v[0] for v in verts]
    zs = [v[2] for v in verts]
    cy = min(v[1] for v in verts)
    cx = (max(xs) + min(xs)) * 0.5
    cz = (max(zs) + min(zs)) * 0.5

    def transform(x, y, z):
        return (x - cx, y - cy, z - cz)

    mesh = bake_mesh(verts, faces, colors, transform, digits=3)
    mesh['name'] = obj_path.stem
    mesh['height'] = round(max(v[1] for v in verts) - cy, 3)
    return mesh


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--packs', default='/tmp/ironveil-packs')
    ap.add_argument('--preview', action='store_true')
    args = ap.parse_args()
    packs = Path(args.packs)
    gun_dir = packs / 'guns' / 'Ultimate Gun Pack - July 2019' / 'OBJ'
    nature_dir = packs / 'nature' / 'Ultimate Nature Pack - Jun 2019' / 'OBJ'
    OUT.mkdir(parents=True, exist_ok=True)

    guns = {}
    for key, (source, length) in GUNS.items():
        rec = gun_record(gun_dir / f'{source}.obj', length)
        rec['source'] = source
        guns[key] = rec
    if args.preview:
        for source in GUNS_PREVIEW:
            rec = gun_record(gun_dir / f'{source}.obj', 0.85)
            rec['source'] = source
            guns[f'preview_{source}'] = rec
    (OUT / 'guns.json').write_text(json.dumps(guns, separators=(',', ':')))

    flora = {}
    for name in FLORA:
        flora[name] = flora_record(nature_dir / f'{name}.obj')
    (OUT / 'flora.json').write_text(json.dumps(flora, separators=(',', ':')))

    total_gun_tris = sum(g['triangles'] for g in guns.values())
    total_flora_tris = sum(f['triangles'] for f in flora.values())
    print(f'guns.json: {len(guns)} models, {total_gun_tris} tris')
    print(f'flora.json: {len(flora)} models, {total_flora_tris} tris')
    for k, v in guns.items():
        if not k.startswith('preview_'):
            print(f"  {k:6s} <- {v['source']:16s} tris={v['triangles']} half={v['halfExtents']}")


if __name__ == '__main__':
    main()

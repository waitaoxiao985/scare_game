import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const texturesPath = path.resolve(currentDir, '../scene/corridorTextures.ts');
const interiorPropsPath = path.resolve(currentDir, '../scene/interiorProps.ts');
const fontAssetPath = path.resolve(currentDir, '../assets/fonts/WallPaintBrush.woff2');
const fontLicensePath = path.resolve(currentDir, '../assets/fonts/OFL-ZhiMangXing.txt');
const fontSourcesDocPath = path.resolve(currentDir, '../../docs/FONT_SOURCES.md');

function extractBlock(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Expected to find start marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `Expected to find end marker: ${endMarker}`);
  return source.slice(start, end);
}

test('WallPaintBrush.woff2 subset and SIL OFL 1.1 provenance docs are bundled and compact (<120 KiB)', () => {
  assert.equal(fs.existsSync(fontAssetPath), true, 'WallPaintBrush.woff2 must exist in src/assets/fonts/');
  const stat = fs.statSync(fontAssetPath);
  assert.ok(stat.size > 16 * 1024, `WallPaintBrush.woff2 looks unexpectedly tiny (${stat.size} bytes)`);
  assert.ok(
    stat.size < 120 * 1024,
    `WallPaintBrush.woff2 must stay compact (<120 KiB), got ${(stat.size / 1024).toFixed(2)} KiB`
  );

  // Verify WOFF2 magic header ("wOF2")
  const header = fs.readFileSync(fontAssetPath).subarray(0, 4).toString('ascii');
  assert.equal(header, 'wOF2', 'WallPaintBrush.woff2 must have a valid wOF2 binary header');

  assert.equal(fs.existsSync(fontLicensePath), true, 'OFL-ZhiMangXing.txt license must be archived alongside font');
  assert.equal(fs.existsSync(fontSourcesDocPath), true, 'docs/FONT_SOURCES.md must document bundled fonts');
  const doc = fs.readFileSync(fontSourcesDocPath, 'utf8');
  assert.match(doc, /WallPaintBrush\.woff2/, 'FONT_SOURCES.md must document WallPaintBrush.woff2');
  assert.match(doc, /Zhi\s*Mang\s*Xing|钟齐志莽行书/, 'FONT_SOURCES.md must record Zhi Mang Xing font name');
  assert.match(doc, /SIL Open Font License 1\.1/, 'FONT_SOURCES.md must record SIL OFL 1.1 license');
  assert.match(doc, /https:\/\/github\.com\/google\/fonts\//, 'FONT_SOURCES.md must cite official GitHub source URL');
});

test('createDirectionalSignTexture and createFloorStencilTexture render giant WallPaintBrush transparent paint art with auto-redraw and NearestFilter', () => {
  const src = fs.readFileSync(texturesPath, 'utf8');

  const wallHelpersSection = extractBlock(
    src,
    'const WALL_PAINT_FONT_FAMILY',
    'export function createExitLightboxTexture'
  );
  const directionalFn = extractBlock(
    src,
    'export function createDirectionalSignTexture(',
    'export function createFloorStencilTexture('
  );
  const floorStencilFn = extractBlock(
    src,
    'export function createFloorStencilTexture(',
    'export function createExitLightboxTexture('
  );

  // FontFace dynamic loading + automatic mounted-texture repaint contract
  assert.match(
    wallHelpersSection,
    /new URL\(['"]\.\.\/assets\/fonts\/WallPaintBrush\.woff2['"],\s*import\.meta\.url\)\.href/,
    'corridorTextures.ts must resolve WallPaintBrush.woff2 via import.meta.url'
  );
  assert.match(
    wallHelpersSection,
    /new FontFace\(WALL_PAINT_FONT_FAMILY,/,
    'corridorTextures.ts must load WallPaintBrush through FontFace'
  );
  assert.match(
    wallHelpersSection,
    /document\.fonts\.add\(/,
    'corridorTextures.ts must register loaded FontFace into document.fonts'
  );
  assert.match(
    wallHelpersSection,
    /tex\.needsUpdate\s*=\s*true/,
    'wall sign textures must auto-repaint and set tex.needsUpdate = true when WallPaintBrush finishes loading'
  );
  assert.match(
    wallHelpersSection,
    /function drawHandBrushedPaintArrow\(/,
    'directional arrows must be hand-brushed rather than system fallback glyphs'
  );

  for (const [name, fnSrc] of [
    ['createDirectionalSignTexture', directionalFn],
    ['createFloorStencilTexture', floorStencilFn],
  ] as const) {
    assert.match(fnSrc, /ctx\.clearRect\(\s*0\s*,\s*0\s*,/, `${name} must clear canvas to transparent`);
    assert.equal(fnSrc.includes('fillRect(0, 0'), false, `${name} must not fill an opaque backing rectangle`);
    assert.equal(fnSrc.includes('strokeRect('), false, `${name} must not draw a rectangular sign border`);
    assert.match(fnSrc, /WALL_PAINT_FONT_STACK/, `${name} must paint using WallPaintBrush font stack`);
    assert.match(fnSrc, /registerWallSignFontRedraw\(tex,/, `${name} must register post-font-load redraw`);
    assert.match(fnSrc, /tex\.minFilter\s*=\s*THREE\.NearestFilter/, `${name} must use NearestFilter minFilter`);
    assert.match(fnSrc, /tex\.magFilter\s*=\s*THREE\.NearestFilter/, `${name} must use NearestFilter magFilter`);
    assert.match(fnSrc, /tex\.generateMipmaps\s*=\s*false/, `${name} must disable mipmaps for crisp pixel look`);
    assert.equal(fnSrc.includes('Math.random('), false, `${name} must use deterministic text-hash RNG`);
  }

  assert.equal(
    wallHelpersSection.includes('fillRect(0, 0'),
    false,
    'Wall stencil helpers must not fill an opaque full-canvas plate'
  );
  assert.equal(
    wallHelpersSection.includes('strokeRect('),
    false,
    'Wall stencil helpers must not draw a rectangular sign border'
  );
  assert.equal(
    wallHelpersSection.includes('Math.random('),
    false,
    'Wall stencil weathering must be deterministic without Math.random()'
  );
  assert.match(
    wallHelpersSection,
    /globalCompositeOperation\s*=\s*['"]destination-out['"]/,
    'Wall stencil weathering must carve plaster flaking and cracks via destination-out'
  );
  assert.match(
    wallHelpersSection,
    /ctx\.strokeStyle\s*=\s*seepColor/,
    'Wall brush lettering must layer a dark charcoal-brown pigment soak under-edge for 270p readability'
  );

  // Oversized brush calligraphy sizing (~92-118px main, ~60-72px subtext) & gentle subtext weathering
  assert.match(
    directionalFn,
    /baseFontSize:\s*(?:9[2-9]|1[01]\d)/,
    'directional primary font must be giant brush size (92–118px)'
  );
  assert.match(
    floorStencilFn,
    /baseFontSize:\s*(?:9[2-9]|1[01]\d)/,
    'floor_stencil primary font must be giant brush size (92–118px)'
  );
  assert.match(
    directionalFn,
    /baseFontSize:\s*(?:6\d|7[0-2])/,
    'directional subtext font must be oversized (60–72px) for 270p legibility'
  );
  assert.match(
    floorStencilFn,
    /baseFontSize:\s*(?:6\d|7[0-2])/,
    'floor_stencil subtext font must be oversized (60–72px) for 270p legibility'
  );
  assert.match(
    directionalFn,
    /applyWallPaintWeathering\(ctx,\s*subBounds,[\s\S]*?flakeMaxAlpha:\s*0\.[23]\d/,
    'directional subtext must use gentler destination-out flaking than primary text'
  );
  assert.match(
    floorStencilFn,
    /applyWallPaintWeathering\(ctx,\s*subBounds,[\s\S]*?flakeMaxAlpha:\s*0\.[23]\d/,
    'floor_stencil subtext must use gentler destination-out flaking than primary text'
  );
});

test('createDiegeticSignGroup renders directional/floor_stencil as oversized wall-flush transparent planes (2.55x1.05m) while keeping solid room_plaque and exit_lightbox', () => {
  const src = fs.readFileSync(interiorPropsPath, 'utf8').replace(/\r\n/g, '\n');
  const signGroupFn = extractBlock(
    src,
    'export function createDiegeticSignGroup(',
    'function buildDutyDesktopProps('
  );

  const wallBranchMarker = "  const tex =\n    spec.kind === 'floor_stencil'";
  const roomPlaqueBranch = extractBlock(
    signGroupFn,
    "if (spec.kind === 'room_plaque')",
    "if (spec.kind === 'exit_lightbox')"
  );
  const exitLightboxBranch = extractBlock(
    signGroupFn,
    "if (spec.kind === 'exit_lightbox')",
    wallBranchMarker
  );
  const wallStart = signGroupFn.indexOf(wallBranchMarker);
  assert.notEqual(wallStart, -1, 'Expected directional/floor_stencil branch in createDiegeticSignGroup');
  const wallStencilBranch = signGroupFn.slice(wallStart);

  assert.match(roomPlaqueBranch, /new THREE\.BoxGeometry\(/, 'room_plaque must keep its solid enamel box');
  assert.match(exitLightboxBranch, /new THREE\.BoxGeometry\(/, 'exit_lightbox must keep its solid lightbox frame');

  assert.equal(
    wallStencilBranch.includes('BoxGeometry'),
    false,
    'directional and floor_stencil must not use BoxGeometry backing plates'
  );
  assert.match(
    wallStencilBranch,
    /new THREE\.PlaneGeometry\(\s*2\.55\s*,\s*1\.05\s*\)/,
    'directional and floor_stencil must use oversized PlaneGeometry(2.55, 1.05)'
  );
  assert.match(wallStencilBranch, /\.position\.z\s*=\s*0\.008/, 'wall stencil plane must sit at z = 0.008');
  assert.match(wallStencilBranch, /transparent:\s*true/, 'wall stencil material must be transparent');
  assert.match(wallStencilBranch, /alphaTest:\s*0\.06/, 'wall stencil material must set alphaTest: 0.06');
  assert.match(wallStencilBranch, /depthWrite:\s*false/, 'wall stencil material must disable depthWrite');
  assert.match(wallStencilBranch, /polygonOffset:\s*true/, 'wall stencil material must enable polygonOffset');
  assert.match(wallStencilBranch, /polygonOffsetFactor:\s*-2/, 'wall stencil material must set polygonOffsetFactor: -2');
  assert.match(wallStencilBranch, /polygonOffsetUnits:\s*-2/, 'wall stencil material must set polygonOffsetUnits: -2');
  assert.match(wallStencilBranch, /roughness:\s*0\.94/, 'wall stencil material must have matte plaster roughness 0.94');
  assert.match(wallStencilBranch, /metalness:\s*0(?:\.0)?/, 'wall stencil material must have zero metalness');
  assert.match(
    wallStencilBranch,
    /emissive:\s*spec\.kind\s*===\s*['"]floor_stencil['"]\s*\?\s*0x6a221c\s*:\s*0x7c745e/,
    'wall stencil material must use subtle kind-specific emissive tint'
  );
  assert.match(wallStencilBranch, /emissiveMap:\s*tex/, 'wall stencil material must bind emissiveMap to tex');
  assert.match(wallStencilBranch, /emissiveIntensity:\s*0\.14/, 'wall stencil material must use restrained emissiveIntensity: 0.14');
});

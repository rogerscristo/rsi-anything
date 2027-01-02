-- Naive baseline Aseprite script: "Isometric Cozy Floating Island Campfire Diorama"
-- Canvas: 96x96, 8 frames, 120ms/frame (~8.33 FPS).
-- Intentionally crude static seed: flat 4-color isometric green/brown diamond slab
-- with a tiny static orange square for a campfire so the RSI harness has clear defects to fix.

local outDir = os.getenv("DIORAMA_OUT_DIR") or "out"
app.fs.makeAllDirectories(outDir)

local W = 96
local H = 96
local FRAMES = 8
local FRAME_DURATION = 0.12 -- 120 ms/frame

local rgba = app.pixelColor.rgba
local COL_GRASS  = rgba(76, 148, 72, 255)   -- flat grass green
local COL_DIRT_L = rgba(128, 86, 56, 255)   -- flat left cliff brown
local COL_DIRT_R = rgba(96, 62, 42, 255)    -- flat right cliff brown
local COL_FIRE   = rgba(235, 128, 36, 255)  -- flat orange campfire square

local function plot(img, x, y, col)
  local ix = math.floor(x + 0.5)
  local iy = math.floor(y + 0.5)
  if ix >= 0 and ix < img.width and iy >= 0 and iy < img.height then
    img:drawPixel(ix, iy, col)
  end
end

local function fillRect(img, x0, y0, w, h, col)
  for y = y0, y0 + h - 1 do
    for x = x0, x0 + w - 1 do
      plot(img, x, y, col)
    end
  end
end

-- Draw a flat 2:1 isometric diamond top slab and straight vertical earth walls
local function drawFlatSlab(img, cx, cy, rx, ry, thickness)
  -- Top grass diamond: |dx|/rx + |dy|/ry <= 1
  for dy = -ry, ry do
    local halfW = math.floor(rx * (1 - math.abs(dy) / ry) + 0.001)
    for dx = -halfW, halfW do
      plot(img, cx + dx, cy + dy, COL_GRASS)
    end
  end

  -- Straight vertical dirt cliff walls hanging from lower diamond edges
  for dx = -rx, rx do
    local edgeY = cy + math.floor(ry * (1 - math.abs(dx) / rx) + 0.001)
    local col = dx <= 0 and COL_DIRT_L or COL_DIRT_R
    for t = 1, thickness do
      plot(img, cx + dx, edgeY + t, col)
    end
  end
end

local spr = Sprite(W, H, ColorMode.RGB)
spr.layers[1].name = "bg"
local bgLayer = spr.layers[1]
local islandLayer = spr:newLayer()
islandLayer.name = "island"
local propsLayer = spr:newLayer()
propsLayer.name = "props"

spr.frames[1].duration = FRAME_DURATION
for f = 2, FRAMES do
  local fr = spr:newEmptyFrame()
  fr.duration = FRAME_DURATION
end

for f = 1, FRAMES do
  local bgImg = Image(W, H, ColorMode.RGB)
  local islandImg = Image(W, H, ColorMode.RGB)
  local propsImg = Image(W, H, ColorMode.RGB)

  -- Flat static diamond slab (centered at 48, 46; bounds roughly x=[22..74], y=[33..68])
  drawFlatSlab(islandImg, 48, 46, 26, 13, 9)

  -- Tiny static orange square for a campfire
  fillRect(propsImg, 46, 43, 5, 5, COL_FIRE)

  spr:newCel(bgLayer, f, bgImg)
  spr:newCel(islandLayer, f, islandImg)
  spr:newCel(propsLayer, f, propsImg)
end

local asePath = app.fs.joinPath(outDir, "diorama.aseprite")
spr:saveAs(asePath)

local sheetPath = app.fs.joinPath(outDir, "sheet.png")
app.command.ExportSpriteSheet{
  ui = false,
  askOverwrite = false,
  type = SpriteSheetType.HORIZONTAL,
  textureFilename = sheetPath,
  splitLayers = false,
  trim = false,
  mergeDuplicates = false
}

local gifPath = app.fs.joinPath(outDir, "diorama_1x.gif")
spr:saveCopyAs(gifPath)

spr:close()

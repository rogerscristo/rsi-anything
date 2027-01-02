-- Naive baseline Aseprite script: "Camel Riding a Bicycle" (64x64, 8 frames, 100ms/frame).
-- Intentionally crude seed: static wireframe circles for wheels, flat 4-color fill,
-- blocky rectangle-camel with a square hump and stiff stick leg, tiny 1px bob on frames 4-5.

local outDir = os.getenv("CAMEL_OUT_DIR") or "out"
app.fs.makeAllDirectories(outDir)

local W = 64
local H = 64
local FRAMES = 8
local FRAME_DURATION = 0.1 -- 100 ms = 10 FPS

local rgba = app.pixelColor.rgba
local COL_FRAME  = rgba(52, 54, 58, 255)    -- flat dark gray wireframe bike / tires
local COL_CAMEL  = rgba(150, 108, 66, 255)  -- flat brown rectangle-camel
local COL_HUMP   = rgba(130, 92, 56, 255)   -- slightly darker flat brown hump/legs
local COL_MUZZLE = rgba(192, 162, 120, 255) -- flat tan snout box

local function plot(img, x, y, col)
  local ix = math.floor(x + 0.5)
  local iy = math.floor(y + 0.5)
  if ix >= 0 and ix < img.width and iy >= 0 and iy < img.height then
    img:drawPixel(ix, iy, col)
  end
end

local function drawLine(img, x0, y0, x1, y1, col)
  x0 = math.floor(x0 + 0.5)
  y0 = math.floor(y0 + 0.5)
  x1 = math.floor(x1 + 0.5)
  y1 = math.floor(y1 + 0.5)
  local dx = math.abs(x1 - x0)
  local sx = x0 < x1 and 1 or -1
  local dy = -math.abs(y1 - y0)
  local sy = y0 < y1 and 1 or -1
  local err = dx + dy
  while true do
    plot(img, x0, y0, col)
    if x0 == x1 and y0 == y1 then break end
    local e2 = 2 * err
    if e2 >= dy then
      err = err + dy
      x0 = x0 + sx
    end
    if e2 <= dx then
      err = err + dx
      y0 = y0 + sy
    end
  end
end

local function drawCircleOutline(img, cx, cy, r, col)
  local x = r
  local y = 0
  local err = 1 - x
  while x >= y do
    plot(img, cx + x, cy + y, col)
    plot(img, cx + y, cy + x, col)
    plot(img, cx - y, cy + x, col)
    plot(img, cx - x, cy + y, col)
    plot(img, cx - x, cy - y, col)
    plot(img, cx - y, cy - x, col)
    plot(img, cx + y, cy - x, col)
    plot(img, cx + x, cy - y, col)
    y = y + 1
    if err < 0 then
      err = err + 2 * y + 1
    else
      x = x - 1
      err = err + 2 * (y - x) + 1
    end
  end
end

local function fillRect(img, x0, y0, w, h, col)
  for y = y0, y0 + h - 1 do
    for x = x0, x0 + w - 1 do
      plot(img, x, y, col)
    end
  end
end

local spr = Sprite(W, H, ColorMode.RGB)
spr.layers[1].name = "bg"
local bgLayer = spr.layers[1]
local bikeLayer = spr:newLayer()
bikeLayer.name = "bike"
local camelLayer = spr:newLayer()
camelLayer.name = "camel"

spr.frames[1].duration = FRAME_DURATION
for f = 2, FRAMES do
  local fr = spr:newEmptyFrame()
  fr.duration = FRAME_DURATION
end

for f = 1, FRAMES do
  local bgImg = Image(W, H, ColorMode.RGB)
  local bikeImg = Image(W, H, ColorMode.RGB)
  local camImg = Image(W, H, ColorMode.RGB)

  -- Static wireframe bicycle: two plain circles (no spokes, no rotation) + stick frame.
  local rearX, wheelY, wheelR = 18, 47, 9
  local frontX = 46
  drawCircleOutline(bikeImg, rearX, wheelY, wheelR, COL_FRAME)
  drawCircleOutline(bikeImg, frontX, wheelY, wheelR, COL_FRAME)
  plot(bikeImg, rearX, wheelY, COL_FRAME)
  plot(bikeImg, frontX, wheelY, COL_FRAME)

  drawLine(bikeImg, rearX, wheelY, 31, 47, COL_FRAME)
  drawLine(bikeImg, rearX, wheelY, 25, 35, COL_FRAME)
  drawLine(bikeImg, 31, 47, 25, 35, COL_FRAME)
  drawLine(bikeImg, 25, 35, 41, 35, COL_FRAME)
  drawLine(bikeImg, 31, 47, 41, 35, COL_FRAME)
  drawLine(bikeImg, 41, 35, frontX, wheelY, COL_FRAME)
  drawLine(bikeImg, 41, 35, 40, 29, COL_FRAME)
  drawLine(bikeImg, 38, 29, 43, 29, COL_FRAME)
  fillRect(bikeImg, 22, 33, 6, 2, COL_HUMP)

  -- Crude blocky rectangle-camel with square hump and tiny 1px bob on frames 4-5
  local bob = (f == 4 or f == 5) and -1 or 0

  -- Static stick legs
  drawLine(camImg, 24, 33 + bob, 31, 47, COL_HUMP)
  drawLine(camImg, 31, 31 + bob, 40, 29, COL_HUMP)

  -- Blocky rectangular body
  fillRect(camImg, 17, 25 + bob, 16, 8, COL_CAMEL)
  -- Square hump on back
  fillRect(camImg, 21, 18 + bob, 8, 7, COL_HUMP)
  -- Stiff vertical rectangle neck
  fillRect(camImg, 32, 16 + bob, 4, 13, COL_CAMEL)
  -- Boxy head
  fillRect(camImg, 32, 12 + bob, 7, 5, COL_CAMEL)
  -- Flat snout box
  fillRect(camImg, 39, 14 + bob, 5, 3, COL_MUZZLE)
  -- Tiny dot eye
  plot(camImg, 36, 13 + bob, COL_FRAME)

  spr:newCel(bgLayer, f, bgImg)
  spr:newCel(bikeLayer, f, bikeImg)
  spr:newCel(camelLayer, f, camImg)
end

local asePath = app.fs.joinPath(outDir, "camel.aseprite")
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

local gifPath = app.fs.joinPath(outDir, "camel_1x.gif")
spr:saveCopyAs(gifPath)

spr:close()

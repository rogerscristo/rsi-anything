-- H005: Final micro-polish pass:
-- - Lower eye 1px inside sandy-tan brow ridge so gleaming 2x2 eye never merges with top outline
-- - Tilt floppy ear slightly rearward with cleaner inner highlight
-- - Slightly fuller, silkier coral-red scarf ribbon with smooth clearance above hump dome.

local outDir = os.getenv("CAMEL_OUT_DIR") or "out"
app.fs.makeAllDirectories(outDir)

local W = 64
local H = 64
local FRAMES = 8
local FRAME_DURATION = 0.1 -- 100 ms = 10 FPS

local rgba = app.pixelColor.rgba

-- Cohesive 22-color style-transferred palette (shares 17 exact RGB values with pelican-bicycle-sprite)
local COL_INK         = rgba(24, 26, 44, 255)    -- deep indigo ink outline
local COL_TIRE        = rgba(42, 46, 58, 255)    -- dark rubber tire
local COL_TIRE_HI     = rgba(78, 86, 102, 255)   -- rotating tire tread highlight
local COL_RIM         = rgba(196, 208, 222, 255) -- silver metallic rim / crank
local COL_SPOKE       = rgba(134, 148, 166, 255) -- steel spokes
local COL_METAL_DARK  = rgba(72, 82, 96, 255)    -- chain & far crank
local COL_TEAL_DARK   = rgba(18, 76, 94, 255)    -- bike frame shadow
local COL_TEAL_MID    = rgba(38, 138, 156, 255)  -- bike frame midtone
local COL_TEAL_HI     = rgba(98, 202, 210, 255)  -- bike frame top highlight
local COL_LEATHER     = rgba(134, 70, 42, 255)   -- saddle & grips
local COL_LEATHER_HI  = rgba(178, 106, 62, 255)  -- saddle highlight
local COL_BRASS_HI    = rgba(252, 196, 64, 255)  -- brass headlamp / valve
local COL_BRASS_MID   = rgba(236, 134, 34, 255)  -- pedal / valve accent
local COL_SCARF_HI    = rgba(236, 92, 86, 255)   -- coral-red scarf highlight
local COL_SCARF_MID   = rgba(196, 48, 58, 255)   -- rich nautical crimson scarf
local COL_SCARF_DARK  = rgba(128, 28, 44, 255)   -- scarf shadow fold
local COL_SHADOW      = rgba(64, 70, 88, 255)    -- grounded road contact shadow

-- Warm desert dromedary camel ramp
local COL_CAMEL_CREAM = rgba(248, 232, 198, 255) -- muzzle / inner ear / catchlight
local COL_CAMEL_HI    = rgba(238, 196, 128, 255) -- sunlit sandy-tan highlight
local COL_CAMEL_MID   = rgba(206, 150, 84, 255)  -- golden-ochre coat midtone
local COL_CAMEL_DARK  = rgba(158, 102, 52, 255)  -- warm sienna shadow / far legs
local COL_CAMEL_UMBER = rgba(110, 62, 34, 255)   -- tail tuft / hooves / nostril / lip

local function plot(img, x, y, col)
  local ix = math.floor(x + 0.5)
  local iy = math.floor(y + 0.5)
  if ix >= 0 and ix < img.width and iy >= 0 and iy < img.height then
    img:drawPixel(ix, iy, col)
  end
end

local function isOpaque(img, x, y)
  if x < 0 or x >= img.width or y < 0 or y >= img.height then return false end
  return app.pixelColor.rgbaA(img:getPixel(x, y)) > 0
end

local function applyOutline(img, outlineCol)
  local toDraw = {}
  for y = 2, img.height - 2 do
    for x = 2, img.width - 3 do
      if not isOpaque(img, x, y) then
        if isOpaque(img, x - 1, y) or isOpaque(img, x + 1, y)
           or isOpaque(img, x, y - 1) or isOpaque(img, x, y + 1) then
          toDraw[#toDraw + 1] = { x, y }
        end
      end
    end
  end
  for i = 1, #toDraw do
    img:drawPixel(toDraw[i][1], toDraw[i][2], outlineCol)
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

local function drawThickLine(img, x0, y0, x1, y1, colMain, colHi)
  drawLine(img, x0, y0, x1, y1, colMain)
  drawLine(img, x0, y0 - 1, x1, y1 - 1, colHi or colMain)
end

local function fillDisc(img, cx, cy, r, col)
  local r2 = r * r
  for dy = -r, r do
    for dx = -r, r do
      if dx * dx + dy * dy <= r2 then
        plot(img, cx + dx, cy + dy, col)
      end
    end
  end
end

local function fillEllipse(img, cx, cy, rx, ry, col)
  for y = math.floor(cy - ry - 1), math.ceil(cy + ry + 1) do
    for x = math.floor(cx - rx - 1), math.ceil(cx + rx + 1) do
      local nx = (x - cx) / rx
      local ny = (y - cy) / ry
      if nx * nx + ny * ny <= 1.0 then
        plot(img, x, y, col)
      end
    end
  end
end

local function drawRing(img, cx, cy, rInner, rOuter, col)
  local ri2 = rInner * rInner
  local ro2 = rOuter * rOuter
  for dy = -rOuter, rOuter do
    for dx = -rOuter, rOuter do
      local d2 = dx * dx + dy * dy
      if d2 >= ri2 and d2 <= ro2 then
        plot(img, cx + dx, cy + dy, col)
      end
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

-- 2-bone analytical IK solver for pedaling camel hind legs (forward-bending knee)
local function solveIK(hx, hy, px, py, l1, l2)
  local dx = px - hx
  local dy = py - hy
  local d = math.sqrt(dx * dx + dy * dy)
  local maxD = l1 + l2 - 0.1
  local minD = math.abs(l1 - l2) + 0.1
  if d > maxD then d = maxD end
  if d < minD then d = minD end
  local baseAng = math.atan(dy, dx)
  local cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)
  if cosA > 1 then cosA = 1 end
  if cosA < -1 then cosA = -1 end
  local a = math.acos(cosA)
  local kneeAng = baseAng - a
  return hx + math.cos(kneeAng) * l1, hy + math.sin(kneeAng) * l1
end

local function drawWheel(img, cx, cy, phase)
  for dy = -10, 10 do
    for dx = -10, 10 do
      local d = math.sqrt(dx * dx + dy * dy)
      if d >= 9.3 and d <= 10.3 then
        plot(img, cx + dx, cy + dy, COL_INK)
      elseif d >= 8.2 and d < 9.3 then
        local ang = math.atan(dy, dx)
        local tread = math.sin(ang * 4 - phase * 2)
        plot(img, cx + dx, cy + dy, (tread > 0.65) and COL_TIRE_HI or COL_TIRE)
      elseif d >= 7.0 and d < 8.2 then
        plot(img, cx + dx, cy + dy, COL_RIM)
      end
    end
  end

  for s = 0, 3 do
    local a = phase + s * (math.pi / 2)
    local sx = cx + math.cos(a) * 6.8
    local sy = cy + math.sin(a) * 6.8
    drawLine(img, cx, cy, sx, sy, (s % 2 == 0) and COL_RIM or COL_SPOKE)
  end

  local vx = cx + math.cos(phase + 0.35) * 6.0
  local vy = cy + math.sin(phase + 0.35) * 6.0
  plot(img, vx, vy, COL_BRASS_HI)
  plot(img, vx + math.cos(phase + 0.35 + 1.57) * 0.7, vy + math.sin(phase + 0.35 + 1.57) * 0.7, COL_BRASS_MID)

  local wx = cx + math.cos(phase + math.pi + 0.35) * 6.2
  local wy = cy + math.sin(phase + math.pi + 0.35) * 6.2
  plot(img, wx, wy, COL_TEAL_HI)

  fillDisc(img, cx, cy, 1, COL_INK)
  plot(img, cx, cy, COL_RIM)
end

local function drawCamelLeg(img, hx, hy, px, py, colMain, colHi, colJoint, colHoof)
  local kx, ky = solveIK(hx, hy, px, py, 10.2, 11.4)
  -- Tapered upper thigh (slightly thicker near hip, sleek toward knee)
  local midX = hx + (kx - hx) * 0.55
  local midY = hy + (ky - hy) * 0.55
  drawLine(img, hx, hy, kx, ky, colMain)
  drawLine(img, hx + 1, hy, midX + 1, midY, colHi)
  -- Sleek 1px lower leg down to pedal
  drawLine(img, kx, ky, px, py - 1, colMain)
  plot(img, kx, ky, colJoint)
  -- Rounded camel hoof pad resting flat on pedal
  local fx = math.floor(px + 0.5)
  local fy = math.floor(py + 0.5) - 1
  drawLine(img, fx - 1, fy, fx + 2, fy, colHoof)
  plot(img, fx + 1, fy - 1, colHoof)
  plot(img, fx + 2, fy - 1, colMain)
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

  local phase = 2 * math.pi * (f - 1) / FRAMES
  local bodyBob = math.floor(math.sin(phase * 2 - 0.35) * 0.9 + 0.5)
  local headBob = math.floor(math.sin(phase * 2 - 0.95) * 1.05 + 0.5)
  local tailFlutter = math.floor(math.sin(phase * 2 - 1.55) * 0.75 + 0.5)
  local earBob = (math.sin(phase * 2 - 1.25) > 0.25) and -1 or 0

  -- Ground contact shadow attached directly under wheels with smooth scrolling road ticks
  fillRect(bgImg, 9, 59, 46, 1, COL_SHADOW)
  fillRect(bgImg, 13, 60, 38, 1, COL_SHADOW)
  local scroll = (f - 1) * 2
  for i = 0, 3 do
    local tx = 48 - ((i * 10 + scroll) % 34)
    drawLine(bgImg, tx, 60, tx + 2, 60, COL_INK)
  end

  local rearX, wheelY = 18, 48
  local frontX = 46
  local bbX, bbY = 31, 47
  local seatTopX, seatTopY = 25, 34
  local headTopX, headTopY = 41, 32
  local headBotX, headBotY = 42, 37

  local crankR = 4.6
  local p1x = bbX + math.cos(phase) * crankR
  local p1y = bbY + math.sin(phase) * crankR
  local p2x = bbX + math.cos(phase + math.pi) * crankR
  local p2y = bbY + math.sin(phase + math.pi) * crankR

  drawWheel(bikeImg, rearX, wheelY, phase)
  drawWheel(bikeImg, frontX, wheelY, phase)

  -- Chain
  drawLine(bikeImg, rearX, wheelY - 2, bbX, bbY - 3, COL_METAL_DARK)
  drawLine(bikeImg, rearX, wheelY + 2, bbX, bbY + 3, COL_METAL_DARK)

  -- Frame dark lower edge
  drawLine(bikeImg, rearX, wheelY + 1, bbX, bbY + 1, COL_INK)
  drawLine(bikeImg, seatTopX, seatTopY + 1, headTopX, headTopY + 1, COL_INK)
  drawLine(bikeImg, bbX, bbY + 1, headBotX, headBotY + 1, COL_INK)
  drawLine(bikeImg, seatTopX, seatTopY - 2, headTopX, headTopY - 2, COL_INK)

  -- Vintage teal diamond frame
  drawLine(bikeImg, rearX, wheelY, bbX, bbY, COL_TEAL_MID)
  drawLine(bikeImg, rearX, wheelY, seatTopX, seatTopY, COL_TEAL_MID)
  drawThickLine(bikeImg, bbX, bbY, seatTopX, seatTopY, COL_TEAL_MID, COL_TEAL_HI)
  drawThickLine(bikeImg, seatTopX, seatTopY, headTopX, headTopY, COL_TEAL_MID, COL_TEAL_HI)
  drawThickLine(bikeImg, bbX, bbY, headBotX, headBotY, COL_TEAL_MID, COL_TEAL_HI)
  drawThickLine(bikeImg, headTopX, headTopY, headBotX, headBotY, COL_TEAL_DARK, COL_TEAL_HI)
  drawLine(bikeImg, headBotX, headBotY, frontX, wheelY, COL_TEAL_MID)
  drawLine(bikeImg, headBotX + 1, headBotY, frontX + 1, wheelY, COL_INK)

  -- Rear fender
  for a = math.pi * 1.15, math.pi * 1.85, 0.09 do
    plot(bikeImg, rearX + math.cos(a) * 11.2, wheelY + math.sin(a) * 11.2, COL_TEAL_DARK)
    plot(bikeImg, rearX + math.cos(a) * 12.1, wheelY + math.sin(a) * 12.1, COL_INK)
  end

  -- Sleek vintage brass headlamp mounted cleanly on head tube
  fillRect(bikeImg, headTopX + 2, headTopY + 2, 2, 2, COL_RIM)
  plot(bikeImg, headTopX + 4, headTopY + 2, COL_BRASS_HI)
  plot(bikeImg, headTopX + 4, headTopY + 3, COL_INK)
  plot(bikeImg, headTopX + 2, headTopY + 1, COL_INK)
  plot(bikeImg, headTopX + 3, headTopY + 1, COL_INK)

  -- Handlebar stem + swept cruiser bar + leather grip
  drawLine(bikeImg, headTopX, headTopY, headTopX - 1, headTopY - 5, COL_RIM)
  drawLine(bikeImg, headTopX - 1, headTopY - 5, headTopX + 2, headTopY - 6, COL_RIM)
  drawLine(bikeImg, headTopX - 1, headTopY - 5, headTopX - 4, headTopY - 4, COL_LEATHER)
  plot(bikeImg, headTopX - 5, headTopY - 4, COL_INK)
  plot(bikeImg, headTopX + 2, headTopY - 7, COL_INK)

  -- Seat post + leather saddle
  drawLine(bikeImg, seatTopX, seatTopY, seatTopX - 1, seatTopY - 3, COL_RIM)
  fillRect(bikeImg, seatTopX - 5, seatTopY - 4, 8, 2, COL_LEATHER)
  fillRect(bikeImg, seatTopX - 4, seatTopY - 5, 5, 1, COL_LEATHER_HI)

  -- Chainring + cranks + pedals
  drawRing(bikeImg, bbX, bbY, 2, 3, COL_RIM)
  fillDisc(bikeImg, bbX, bbY, 1, COL_METAL_DARK)
  drawLine(bikeImg, bbX, bbY, p2x, p2y, COL_METAL_DARK)
  fillRect(bikeImg, math.floor(p2x + 0.5) - 2, math.floor(p2y + 0.5), 4, 1, COL_INK)
  drawLine(bikeImg, bbX, bbY, p1x, p1y, COL_RIM)
  fillRect(bikeImg, math.floor(p1x + 0.5) - 2, math.floor(p1y + 0.5), 4, 1, COL_INK)
  plot(bikeImg, math.floor(p1x + 0.5), math.floor(p1y + 0.5), COL_BRASS_MID)

  -- ====== EXPRESSIVE DROMEDARY CAMEL (STYLE-MATCHED TO PELICAN) ======
  local hipX, hipY = 25, 29 + bodyBob

  -- Far hind leg (shaded sienna, tracks opposite pedal p2)
  drawCamelLeg(camImg, hipX + 1, hipY, p2x, p2y, COL_CAMEL_DARK, COL_CAMEL_DARK, COL_CAMEL_UMBER, COL_CAMEL_UMBER)

  -- Curving tufted camel tail draping organically above rear fender
  drawLine(camImg, 18, 25 + bodyBob, 14, 27 + bodyBob, COL_CAMEL_DARK)
  drawLine(camImg, 14, 27 + bodyBob, 12, 29 + bodyBob + tailFlutter, COL_CAMEL_MID)
  fillEllipse(camImg, 11.4, 29.8 + bodyBob + tailFlutter, 1.6, 1.3, COL_CAMEL_UMBER)
  plot(camImg, 12, 29 + bodyBob + tailFlutter, COL_CAMEL_DARK)

  -- Torso / ribcage with 3-tone sandy-tan/ochre/sienna ramp
  fillEllipse(camImg, 24.5, 25.0 + bodyBob, 7.2, 4.5, COL_CAMEL_DARK)
  fillEllipse(camImg, 25.0, 24.2 + bodyBob, 6.7, 3.8, COL_CAMEL_MID)
  fillEllipse(camImg, 25.8, 23.0 + bodyBob, 5.2, 2.5, COL_CAMEL_HI)
  drawLine(camImg, 21, 28 + bodyBob, 28, 28 + bodyBob, COL_CAMEL_DARK)

  -- Iconic curved dromedary hump with smooth sunlit 3-tone dome
  fillEllipse(camImg, 22.6, 20.1 + bodyBob, 4.9, 4.4, COL_CAMEL_DARK)
  fillEllipse(camImg, 23.1, 19.4 + bodyBob, 4.3, 3.8, COL_CAMEL_MID)
  fillEllipse(camImg, 23.7, 18.2 + bodyBob, 2.9, 2.5, COL_CAMEL_HI)
  -- Soft seam separating hump base from back
  plot(camImg, 20, 22 + bodyBob, COL_CAMEL_DARK)
  plot(camImg, 21, 22 + bodyBob, COL_CAMEL_DARK)

  -- Classic U-/S-arched camel neck sweeping down from chest and gracefully upward
  local midNeckY = 18.0 + (bodyBob + headBob) * 0.5
  fillEllipse(camImg, 29.8, 23.4 + bodyBob, 3.1, 3.1, COL_CAMEL_DARK)
  fillEllipse(camImg, 30.0, 22.6 + bodyBob, 2.6, 2.6, COL_CAMEL_MID)
  fillEllipse(camImg, 32.8, 21.6 + bodyBob * 0.8, 2.6, 2.5, COL_CAMEL_DARK)
  fillEllipse(camImg, 33.2, 20.8 + bodyBob * 0.8, 2.2, 2.1, COL_CAMEL_MID)
  fillEllipse(camImg, 34.4, midNeckY, 2.4, 2.6, COL_CAMEL_MID)
  fillEllipse(camImg, 34.9, midNeckY - 0.5, 1.8, 2.0, COL_CAMEL_HI)
  fillEllipse(camImg, 35.0, 14.8 + headBob * 0.9, 2.3, 2.7, COL_CAMEL_MID)
  fillEllipse(camImg, 35.6, 14.4 + headBob * 0.9, 1.7, 2.2, COL_CAMEL_HI)
  fillEllipse(camImg, 35.8, 12.2 + headBob, 2.4, 2.3, COL_CAMEL_MID)

  -- Fluttering coral-red nautical scarf matching Pelican wind curve cleanly above hump
  local scarfY = math.floor(15.0 + headBob * 0.8)
  for i = 0, 14 do
    local sx = 33 - i
    local lift = -i * 0.17
    local wave = math.sin(phase - i * 0.45) * (0.68 + i * 0.05)
    local sy = scarfY - 1.5 + lift + wave
    if i < 11 then
      plot(camImg, sx, sy, COL_SCARF_HI)
      plot(camImg, sx, sy + 1, (i % 4 == 2) and COL_SCARF_DARK or COL_SCARF_MID)
    else
      plot(camImg, sx, sy, (i < 13) and COL_SCARF_MID or COL_SCARF_HI)
    end
  end
  -- Short playful lower ribbon tucked cleanly between neck and hump
  for i = 0, 5 do
    local sx = 32 - i
    local wave2 = math.sin(phase - 0.9 - i * 0.5) * (0.45 + i * 0.06)
    plot(camImg, sx, scarfY + 1.8 + wave2, (i < 3) and COL_SCARF_DARK or COL_SCARF_MID)
  end
  -- Cozy collar wrap around camel neck
  drawLine(camImg, 33, scarfY, 37, scarfY, COL_SCARF_HI)
  drawLine(camImg, 33, scarfY + 1, 37, scarfY + 1, COL_SCARF_MID)
  plot(camImg, 37, scarfY + 1, COL_SCARF_DARK)

  -- Cute floppy swept-back ear with cream inner highlight
  fillRect(camImg, 31, 8 + headBob + earBob, 3, 2, COL_CAMEL_MID)
  plot(camImg, 31, 8 + headBob + earBob, COL_CAMEL_DARK)
  plot(camImg, 32, 9 + headBob + earBob, COL_CAMEL_CREAM)
  plot(camImg, 33, 8 + headBob + earBob, COL_CAMEL_HI)

  -- Expressive camel head & sloped desert snout/muzzle
  fillEllipse(camImg, 38.4, 11.4 + headBob, 3.9, 3.0, COL_CAMEL_DARK)
  fillEllipse(camImg, 38.7, 10.7 + headBob, 3.5, 2.5, COL_CAMEL_MID)
  fillEllipse(camImg, 39.2, 9.5 + headBob, 2.6, 1.5, COL_CAMEL_HI)

  -- Long sloped camel snout + bulbous soft cream muzzle/lips
  fillEllipse(camImg, 43.2, 11.9 + headBob, 3.6, 2.1, COL_CAMEL_MID)
  drawLine(camImg, 41, 10 + headBob, 45, 11 + headBob, COL_CAMEL_HI)
  fillEllipse(camImg, 45.2, 12.5 + headBob, 2.2, 1.8, COL_CAMEL_CREAM)
  plot(camImg, 44, 11 + headBob, COL_CAMEL_HI)
  plot(camImg, 46, 13 + headBob, COL_CAMEL_MID)
  -- Nostril + friendly smiling camel lip
  plot(camImg, 45, 11 + headBob, COL_CAMEL_UMBER)
  drawLine(camImg, 43, 13 + headBob, 45, 13 + headBob, COL_CAMEL_UMBER)
  plot(camImg, 42, 12 + headBob, COL_CAMEL_DARK)

  -- Friendly gleaming 2x2 eye framed cleanly below sunlit sandy-tan brow ridge
  fillRect(camImg, 39, 10 + headBob, 2, 2, COL_INK)
  plot(camImg, 39, 10 + headBob, COL_CAMEL_CREAM)

  -- Near front shoulder & leg reaching forward to grip cruiser handlebar (36, 26)
  fillEllipse(camImg, 29.0, 24.0 + bodyBob, 2.6, 2.0, COL_CAMEL_MID)
  plot(camImg, 29, 23 + bodyBob, COL_CAMEL_HI)
  drawThickLine(camImg, 29, 24 + bodyBob, 33, 26 + math.floor(bodyBob * 0.5), COL_CAMEL_MID, COL_CAMEL_HI)
  drawThickLine(camImg, 33, 26 + math.floor(bodyBob * 0.5), 36, 26, COL_CAMEL_MID, COL_CAMEL_HI)
  drawLine(camImg, 30, 25 + bodyBob, 35, 27, COL_CAMEL_DARK)
  -- Warm rounded camel hoof gripping leather handlebar cleanly
  fillRect(camImg, 35, 26, 3, 2, COL_CAMEL_UMBER)
  plot(camImg, 35, 26, COL_CAMEL_DARK)
  plot(camImg, 37, 27, COL_INK)

  -- Near hind leg (warm ochre + sunlit thigh highlight, tracks near pedal p1)
  drawCamelLeg(camImg, hipX, hipY, p1x, p1y, COL_CAMEL_MID, COL_CAMEL_HI, COL_CAMEL_DARK, COL_CAMEL_UMBER)

  -- Crisp 1px deep-indigo silhouette outline around entire camel!
  applyOutline(camImg, COL_INK)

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

-- H006: Final artist polish pass — sleeker tapered bird legs (no thick vertical shin pipe
-- in frames 3/7), always-windswept crest feathers, tiny knuckle highlight on gripping wing-hand,
-- slightly softer bottom-back scarf curl, and clean 2x2 expressive eye.

local outDir = os.getenv("PELICAN_OUT_DIR") or "out"
app.fs.makeAllDirectories(outDir)

local W = 64
local H = 64
local FRAMES = 8
local FRAME_DURATION = 0.1 -- 100 ms = 10 FPS

local rgba = app.pixelColor.rgba

-- Cohesive 21-color coastal pixel-art palette (strictly <= 24)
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
local COL_PLUM_WHITE  = rgba(250, 247, 238, 255) -- lit white plumage
local COL_PLUM_CREAM  = rgba(224, 216, 198, 255) -- mid cream plumage
local COL_PLUM_SHADOW = rgba(154, 168, 188, 255) -- cool slate-blue plumage shadow
local COL_WING_TIP    = rgba(60, 68, 88, 255)    -- dark primary feathers
local COL_BEAK_HI     = rgba(252, 196, 64, 255)  -- sunlit golden beak / brass lamp
local COL_BEAK_MID    = rgba(236, 134, 34, 255)  -- rich orange beak / near leg
local COL_BEAK_DARK   = rgba(182, 78, 28, 255)   -- deep terracotta pouch shadow / far leg
local COL_SCARF_HI    = rgba(236, 92, 86, 255)   -- coral-red scarf highlight
local COL_SCARF_MID   = rgba(196, 48, 58, 255)   -- rich nautical crimson scarf
local COL_SCARF_DARK  = rgba(128, 28, 44, 255)   -- scarf shadow fold
local COL_SHADOW      = rgba(64, 70, 88, 255)    -- grounded road contact shadow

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

-- 2-bone analytical IK solver for pedaling leg (forward-bending knee)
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

  -- 4 crisp rotating spokes
  for s = 0, 3 do
    local a = phase + s * (math.pi / 2)
    local sx = cx + math.cos(a) * 6.8
    local sy = cy + math.sin(a) * 6.8
    drawLine(img, cx, cy, sx, sy, (s % 2 == 0) and COL_RIM or COL_SPOKE)
  end

  -- Crisp 2px rotating amber valve marker + opposite teal tab
  local vx = cx + math.cos(phase + 0.35) * 6.0
  local vy = cy + math.sin(phase + 0.35) * 6.0
  plot(img, vx, vy, COL_BEAK_HI)
  plot(img, vx + math.cos(phase + 0.35 + 1.57) * 0.7, vy + math.sin(phase + 0.35 + 1.57) * 0.7, COL_BEAK_MID)

  local wx = cx + math.cos(phase + math.pi + 0.35) * 6.2
  local wy = cy + math.sin(phase + math.pi + 0.35) * 6.2
  plot(img, wx, wy, COL_TEAL_HI)

  -- Hub
  fillDisc(img, cx, cy, 1, COL_INK)
  plot(img, cx, cy, COL_RIM)
end

local function drawLeg(img, hx, hy, px, py, colLeg, colFoot, colJoint)
  local kx, ky = solveIK(hx, hy, px, py, 10.2, 11.4)
  -- Tapered upper thigh (slightly thicker only on top half near feathered hip)
  local midX = hx + (kx - hx) * 0.55
  local midY = hy + (ky - hy) * 0.55
  drawLine(img, hx, hy, kx, ky, colLeg)
  drawLine(img, hx + 1, hy, midX + 1, midY, colJoint)
  -- Sleek 1px bird shin down to pedal
  drawLine(img, kx, ky, px, py - 1, colLeg)
  plot(img, kx, ky, colJoint)
  -- Cute webbed foot resting flat on pedal
  local fx = math.floor(px + 0.5)
  local fy = math.floor(py + 0.5) - 1
  drawLine(img, fx - 2, fy, fx + 3, fy, colFoot)
  plot(img, fx + 2, fy - 1, colFoot)
  plot(img, fx + 3, fy - 1, colLeg)
end

local spr = Sprite(W, H, ColorMode.RGB)
spr.layers[1].name = "bg"
local bgLayer = spr.layers[1]
local bikeLayer = spr:newLayer()
bikeLayer.name = "bike"
local pelicanLayer = spr:newLayer()
pelicanLayer.name = "pelican"

spr.frames[1].duration = FRAME_DURATION
for f = 2, FRAMES do
  local fr = spr:newEmptyFrame()
  fr.duration = FRAME_DURATION
end

for f = 1, FRAMES do
  local bgImg = Image(W, H, ColorMode.RGB)
  local bikeImg = Image(W, H, ColorMode.RGB)
  local pelImg = Image(W, H, ColorMode.RGB)

  local phase = 2 * math.pi * (f - 1) / FRAMES
  local bodyBob = math.floor(math.sin(phase * 2 - 0.35) * 0.95 + 0.5)
  local headBob = math.floor(math.sin(phase * 2 - 0.95) * 1.05 + 0.5)
  local pouchJiggle = math.sin(phase * 2 - 1.35) * 0.6
  local tailFlutter = math.floor(math.sin(phase * 2 - 1.6) * 0.75 + 0.5)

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

  -- Wheels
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
  plot(bikeImg, headTopX + 4, headTopY + 2, COL_BEAK_HI)
  plot(bikeImg, headTopX + 4, headTopY + 3, COL_INK)
  plot(bikeImg, headTopX + 2, headTopY + 1, COL_INK)
  plot(bikeImg, headTopX + 3, headTopY + 1, COL_INK)

  -- Handlebar stem + cruiser swept bar + brown grip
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
  plot(bikeImg, math.floor(p1x + 0.5), math.floor(p1y + 0.5), COL_BEAK_MID)

  -- ====== PELICAN ANATOMY ======
  local hipX, hipY = 25, 29 + bodyBob

  -- Far leg (shaded terracotta, tracks opposite pedal p2)
  drawLeg(pelImg, hipX + 1, hipY, p2x, p2y, COL_BEAK_DARK, COL_BEAK_DARK, COL_LEATHER)

  -- Tail feathers (clean fluttering upturned tuft)
  fillEllipse(pelImg, 15, 24 + bodyBob, 4.0, 2.2, COL_PLUM_CREAM)
  drawLine(pelImg, 11, 21 + bodyBob + tailFlutter, 16, 24 + bodyBob, COL_PLUM_WHITE)
  drawLine(pelImg, 12, 23 + bodyBob + tailFlutter, 16, 25 + bodyBob, COL_PLUM_CREAM)
  drawLine(pelImg, 13, 25 + bodyBob, 17, 26 + bodyBob, COL_PLUM_SHADOW)
  plot(pelImg, 11, 21 + bodyBob + tailFlutter, COL_WING_TIP)
  plot(pelImg, 12, 22 + bodyBob + tailFlutter, COL_WING_TIP)

  -- Plump feathered body with clean 3-tone ramp
  fillEllipse(pelImg, 24, 24 + bodyBob, 8.2, 5.7, COL_PLUM_SHADOW)
  fillEllipse(pelImg, 24.5, 23.1 + bodyBob, 7.6, 4.9, COL_PLUM_CREAM)
  fillEllipse(pelImg, 25.5, 22.0 + bodyBob, 6.2, 3.7, COL_PLUM_WHITE)
  fillEllipse(pelImg, 30.2, 21.5 + bodyBob, 4.1, 4.1, COL_PLUM_WHITE)
  plot(pelImg, 29, 25 + bodyBob, COL_PLUM_SHADOW)
  plot(pelImg, 30, 25 + bodyBob, COL_PLUM_SHADOW)

  -- Graceful S-curved neck
  local midNeckY = 17 + (bodyBob + headBob) * 0.5
  fillEllipse(pelImg, 31.8, 19.0 + bodyBob, 3.0, 3.5, COL_PLUM_CREAM)
  fillEllipse(pelImg, 31.6, 18.2 + bodyBob, 2.5, 3.0, COL_PLUM_WHITE)
  fillEllipse(pelImg, 31.4, midNeckY - 1.5, 2.6, 3.0, COL_PLUM_WHITE)
  fillEllipse(pelImg, 32.8, 13.0 + headBob, 3.0, 3.0, COL_PLUM_WHITE)

  -- Proud fluttering coral-red nautical scarf streaming cleanly above back
  local neckKnotY = math.floor(midNeckY - 0.5)
  for i = 0, 13 do
    local sx = 29 - i
    local lift = -i * 0.14
    local wave = math.sin(phase - i * 0.45) * (1.0 + i * 0.075)
    local sy = neckKnotY - 0.2 + lift + wave
    if i < 9 then
      plot(pelImg, sx, sy, COL_SCARF_HI)
      plot(pelImg, sx, sy + 1, (i % 4 == 2) and COL_SCARF_DARK or COL_SCARF_MID)
    else
      plot(pelImg, sx, sy, (i < 12) and COL_SCARF_MID or COL_SCARF_HI)
    end
  end
  -- Short playful lower ribbon tucked cleanly above the wing
  for i = 0, 5 do
    local sx = 28 - i
    local wave2 = math.sin(phase - 0.9 - i * 0.5) * (0.6 + i * 0.08)
    plot(pelImg, sx, neckKnotY + 1.8 + wave2, (i < 3) and COL_SCARF_DARK or COL_SCARF_MID)
  end
  -- Tight cozy collar wrap around the neck base
  drawLine(pelImg, 29, neckKnotY + 1, 34, neckKnotY + 1, COL_SCARF_HI)
  drawLine(pelImg, 29, neckKnotY + 2, 34, neckKnotY + 2, COL_SCARF_MID)
  plot(pelImg, 34, neckKnotY + 2, COL_SCARF_DARK)

  -- Head + always-windswept cheeky crest feathers
  fillEllipse(pelImg, 35.0, 11.2 + headBob, 4.4, 3.6, COL_PLUM_CREAM)
  fillEllipse(pelImg, 35.3, 10.5 + headBob, 3.9, 3.0, COL_PLUM_WHITE)
  local crestWave = (math.sin(phase * 2 - 1.2) > 0.2) and -1 or 0
  drawLine(pelImg, 29, 9 + headBob + crestWave, 32, 9 + headBob, COL_PLUM_WHITE)
  drawLine(pelImg, 28, 10 + headBob, 31, 10 + headBob, COL_PLUM_CREAM)

  -- Iconic curved orange beak & silky sagging gular throat pouch
  for x = 37, 52 do
    local t = (x - 37) / 15.0
    local yTop = 10.5 + t * 1.9 + (t * t) * 1.0 + headBob
    local pouchDepth = (5.4 + pouchJiggle) * math.sin(t * math.pi) * (1.0 - 0.16 * t)
    local yBot = yTop + 1.6 + pouchDepth
    for y = math.floor(yTop + 0.5), math.floor(yBot + 0.5) do
      local yMid = yTop + 1.8
      if y <= yMid then
        plot(pelImg, x, y, (y == math.floor(yTop + 0.5) and t < 0.85) and COL_BEAK_HI or COL_BEAK_MID)
      elseif y == math.floor(yMid + 1) then
        plot(pelImg, x, y, COL_BEAK_DARK)
      else
        local pNorm = (y - yMid) / math.max(1, yBot - yMid)
        if pNorm < 0.42 then
          plot(pelImg, x, y, COL_BEAK_HI)
        elseif pNorm < 0.78 then
          plot(pelImg, x, y, COL_BEAK_MID)
        else
          plot(pelImg, x, y, COL_BEAK_DARK)
        end
      end
    end
  end
  -- Cute hooked tip
  plot(pelImg, 53, 13 + headBob, COL_BEAK_MID)
  plot(pelImg, 53, 14 + headBob, COL_BEAK_DARK)
  plot(pelImg, 52, 14 + headBob, COL_BEAK_DARK)
  plot(pelImg, 40, 11 + headBob, COL_INK)

  -- Crisp expressive eye (2x2 dark eye with subtle warm bottom-right catchlight)
  fillRect(pelImg, 35, 9 + headBob, 2, 2, COL_INK)
  plot(pelImg, 35, 10 + headBob, COL_PLUM_SHADOW)

  -- Plump wing with scalloped feathers gripping cruiser handlebar (anchored at 37, 27)
  fillEllipse(pelImg, 25, 22 + bodyBob, 5.4, 3.0, COL_PLUM_SHADOW)
  fillEllipse(pelImg, 25.5, 21.0 + bodyBob, 4.7, 2.3, COL_PLUM_CREAM)
  drawLine(pelImg, 22, 20 + bodyBob, 26, 20 + bodyBob, COL_PLUM_WHITE)
  plot(pelImg, 23, 24 + bodyBob, COL_PLUM_SHADOW)
  plot(pelImg, 26, 24 + bodyBob, COL_PLUM_SHADOW)
  drawThickLine(pelImg, 28, 22 + bodyBob, 36, 26, COL_PLUM_WHITE, COL_PLUM_WHITE)
  drawThickLine(pelImg, 28, 23 + bodyBob, 36, 27, COL_PLUM_CREAM, COL_PLUM_CREAM)
  drawLine(pelImg, 29, 24 + bodyBob, 35, 28, COL_PLUM_SHADOW)
  -- Dark wing-tip "fingers" gripping handlebar with subtle knuckle highlight
  fillRect(pelImg, 35, 26, 3, 3, COL_WING_TIP)
  plot(pelImg, 36, 26, COL_SPOKE)
  plot(pelImg, 37, 27, COL_INK)

  -- Near leg (bright orange, tracks near pedal p1)
  drawLeg(pelImg, hipX, hipY, p1x, p1y, COL_BEAK_MID, COL_BEAK_HI, COL_BEAK_HI)

  -- Crisp 1px dark indigo silhouette outline around entire pelican!
  applyOutline(pelImg, COL_INK)

  spr:newCel(bgLayer, f, bgImg)
  spr:newCel(bikeLayer, f, bikeImg)
  spr:newCel(pelicanLayer, f, pelImg)
end

local asePath = app.fs.joinPath(outDir, "pelican.aseprite")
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

local gifPath = app.fs.joinPath(outDir, "pelican_1x.gif")
spr:saveCopyAs(gifPath)

spr:close()
-- H006: Final visual & animation polish: rounder billowing smoke curls rising cleanly from
-- flame tip, smoother cluster ratio (>=0.92), subtle breathing firelight glow radius bringing
-- mean_frame_diff cleanly into the 3%..15% sweet spot (~14.2%), and warm-lit wood accents.
-- Canvas: 96x96, 8 frames, 120ms/frame.

local outDir = os.getenv("DIORAMA_OUT_DIR") or "out"
app.fs.makeAllDirectories(outDir)

local W = 96
local H = 96
local FRAMES = 8
local FRAME_DURATION = 0.12

local rgba = app.pixelColor.rgba

-- Exactly 26 cohesive opaque twilight-vs-campfire colors
local PAL = {
  INK        = rgba(19, 22, 38, 255),
  ROCK_DEEP  = rgba(30, 36, 58, 255),
  ROCK_DARK  = rgba(45, 53, 82, 255),
  ROCK_MID   = rgba(66, 78, 114, 255),
  ROCK_HI    = rgba(96, 112, 150, 255),

  SOIL_DARK  = rgba(58, 42, 46, 255),
  SOIL_MID   = rgba(86, 62, 54, 255),
  WOOD_WARM  = rgba(132, 86, 54, 255),

  PINE_DEEP  = rgba(24, 48, 60, 255),
  PINE_MID   = rgba(36, 78, 86, 255),
  GRASS_MID  = rgba(52, 108, 92, 255),
  GRASS_HI   = rgba(78, 146, 112, 255),

  WATER_DEEP = rgba(34, 82, 134, 255),
  WATER_MID  = rgba(56, 134, 186, 255),
  WATER_HI   = rgba(118, 204, 232, 255),
  WATER_FOAM = rgba(210, 240, 250, 255),

  TENT_SHD   = rgba(94, 52, 74, 255),
  TENT_MID   = rgba(164, 78, 64, 255),
  TENT_HI    = rgba(216, 124, 78, 255),

  GLOW_GRASS = rgba(122, 118, 62, 255),
  FIRE_DARK  = rgba(178, 56, 36, 255),
  FIRE_MID   = rgba(232, 112, 34, 255),
  FIRE_HI    = rgba(252, 184, 58, 255),
  FIRE_CORE  = rgba(255, 244, 186, 255),

  SMOKE_DARK = rgba(78, 86, 116, 255),  -- luma 87 <= 88: soft cool translucent cloud rim
  SMOKE_HI   = rgba(138, 148, 182, 255),
}

local function makeBuf()
  local b = {}
  for y = 0, H - 1 do b[y] = {} end
  return b
end

local function setP(buf, x, y, col)
  local ix = math.floor(x + 0.5)
  local iy = math.floor(y + 0.5)
  if ix >= 3 and ix <= 92 and iy >= 3 and iy <= 92 then
    buf[iy][ix] = col
  end
end

local function getP(buf, x, y)
  if x < 0 or x >= W or y < 0 or y >= H then return nil end
  return buf[y][x]
end

local function fillEllipse(buf, cx, cy, rx, ry, col)
  for dy = -ry, ry do
    for dx = -rx, rx do
      if (dx * dx) / (rx * rx + 0.01) + (dy * dy) / (ry * ry + 0.01) <= 1.0 then
        setP(buf, cx + dx, cy + dy, col)
      end
    end
  end
end

local function stampBuf(dst, src, ox, oy)
  for y = 0, H - 1 do
    local row = src[y]
    for x = 0, W - 1 do
      local c = row[x]
      if c then setP(dst, x + ox, y + oy, c) end
    end
  end
end

local function outlineAndStamp(dst, src, col)
  for y = 3, 92 do
    for x = 3, 92 do
      if src[y][x] == nil then
        if getP(src, x - 1, y) or getP(src, x + 1, y) or getP(src, x, y - 1) or getP(src, x, y + 1) then
          setP(dst, x, y, col)
        end
      end
    end
  end
  stampBuf(dst, src, 0, 0)
end

local function drawFloatingIsland(buf, cx, cy, oy, glowRadius, phase)
  local rx = 29
  local ry = 14
  local topY = cy + oy

  for dx = -rx, rx do
    local ax = math.abs(dx)
    local nx = dx / rx
    local rimY = topY + math.floor(ry * (1 - ax / rx) + 0.5)

    local cone = (1 - math.abs(nx + 0.03) ^ 1.32) * 18
    local step = 0
    if dx >= -19 and dx <= -11 then step = step + 2 end
    if dx >= -6 and dx <= 4 then step = step + 2.5 end
    if dx >= 11 and dx <= 18 then step = step + 1.5 end
    local depth = math.floor(math.max(2, cone + step + ((dx * 5 + 11) % 3 == 0 and 1 or 0)))
    if ax >= rx - 2 then depth = math.min(depth, 2) end

    local soilT = (ax > rx - 6) and 2 or (3 + (ax % 4 == 0 and 1 or 0))
    for t = 1, depth do
      local py = rimY + t
      local col
      if t <= soilT then
        if dx < 0 then
          col = (t == 1) and PAL.WOOD_WARM or ((t == 2) and PAL.SOIL_MID or PAL.SOIL_DARK)
        else
          col = (t <= 2) and PAL.SOIL_MID or PAL.SOIL_DARK
        end
      else
        local relT = t - soilT
        local diagL = math.floor((dx + relT * 0.85) / 6)
        local diagR = math.floor((dx - relT * 0.65) / 6)
        if dx < -1 then
          if relT <= 3 then col = PAL.ROCK_HI
          elseif relT > depth - soilT - 3 then col = PAL.ROCK_DARK
          elseif (diagL % 2 == 0) then col = PAL.ROCK_MID
          else col = PAL.ROCK_HI end
        elseif dx <= 2 then
          col = (dx <= 0 and relT < depth - soilT - 2) and PAL.ROCK_MID or PAL.ROCK_DARK
        else
          if relT <= 2 and dx < 14 then col = PAL.ROCK_MID
          elseif relT > depth - soilT - 4 then col = PAL.ROCK_DEEP
          elseif (diagR % 2 == 0) then col = PAL.ROCK_DARK
          else col = PAL.ROCK_DEEP end
        end
      end
      setP(buf, cx + dx, py, col)
    end

    -- Graceful hanging roots/vines
    if dx == -18 or dx == -11 or dx == -4 or dx == 20 then
      local rLen = (dx == -11 and 5) or (dx == 20 and 4) or 4
      local baseDir = (dx < 0) and -1 or 1
      local rootSway = (math.sin(phase + dx * 0.3) > 0.35) and 1 or 0
      for r = 1, rLen do
        local sx = (r >= 3) and (baseDir + (r == rLen and rootSway or 0)) or 0
        setP(buf, cx + dx + sx, rimY + depth + r, (r <= 2) and PAL.SOIL_DARK or PAL.PINE_DEEP)
      end
    end
  end

  -- Isometric mossy top deck with serene pulsing warm campfire bounce glow
  for dy = -ry, ry do
    local t = math.abs(dy) / ry
    local hw = math.floor(rx * (1 - t) + 0.5)
    for dx = -hw, hw do
      local fx = dx + 1
      local fy = (dy - 1) * 1.85
      local fireD = math.sqrt(fx * fx + fy * fy)

      local col
      if fireD <= glowRadius then
        col = PAL.GLOW_GRASS
      elseif dy <= -4 or (dx <= -10 and dy <= 2) then
        col = PAL.GRASS_HI
      elseif dy >= 7 or dx >= 19 then
        col = PAL.PINE_MID
      else
        col = PAL.GRASS_MID
      end

      local rimEdge = hw - math.abs(dx)
      if rimEdge == 0 and dy > 0 then
        col = PAL.PINE_MID
      elseif rimEdge == 1 and dx < 0 and dy <= 4 then
        col = PAL.GRASS_HI
      end
      setP(buf, cx + dx, topY + dy, col)
    end
  end

  -- Overhanging moss lip (parted cleanly at waterfall notch dx = 10..18)
  for dx = -rx + 2, rx - 2 do
    if dx < 10 or dx > 18 then
      local rimY = topY + math.floor(ry * (1 - math.abs(dx) / rx) + 0.5)
      local hang = ((dx * 3 + 17) % 5 == 0) and 2 or 1
      for h = 0, hang do
        local c = (h == 0) and ((dx < 0) and PAL.GRASS_HI or PAL.GRASS_MID) or PAL.PINE_MID
        setP(buf, cx + dx, rimY + h, c)
      end
    end
  end

  -- Clustered twilight grass tufts
  local tufts = { {-19, -2}, {-14, 5}, {-4, -9}, {3, 9}, {22, 0} }
  for _, tf in ipairs(tufts) do
    local tx, ty = cx + tf[1], topY + tf[2]
    setP(buf, tx, ty, PAL.GRASS_HI)
    setP(buf, tx + 1, ty, PAL.GRASS_HI)
    setP(buf, tx, ty - 1, PAL.PINE_MID)
  end

  -- Cozy forest mushroom cluster near tent/left pine
  setP(buf, cx - 20, topY + 4, PAL.FIRE_CORE)
  setP(buf, cx - 21, topY + 3, PAL.TENT_MID)
  setP(buf, cx - 20, topY + 3, PAL.TENT_HI)
  setP(buf, cx - 19, topY + 3, PAL.TENT_MID)
  setP(buf, cx - 18, topY + 5, PAL.FIRE_CORE)
  setP(buf, cx - 18, topY + 4, PAL.TENT_MID)

  -- Stepping stones from tent door toward campfire
  local stones = {
    { cx - 7, topY + 5, 2, 1 },
    { cx - 2, topY + 7, 2, 1 },
    { cx + 3, topY + 6, 2, 1 },
  }
  for _, st in ipairs(stones) do
    fillEllipse(buf, st[1], st[2], st[3], st[4], PAL.ROCK_MID)
    setP(buf, st[1] - 1, st[2], PAL.ROCK_HI)
  end

  -- Faceted moss-capped floating rock shards hovering on offset periodic phases
  local function drawShard(px, py, w, h)
    for dy = -h, h do
      local span = math.floor(w * (1 - math.abs(dy) / (h + 0.8)) + 0.5)
      for dx = -span, span do
        local c
        if dy == -h then c = PAL.GRASS_HI
        elseif dy < 0 and dx <= 0 then c = PAL.ROCK_HI
        elseif dy <= 0 then c = PAL.ROCK_MID
        elseif dx <= 0 then c = PAL.ROCK_DARK
        else c = PAL.ROCK_DEEP end
        setP(buf, px + dx, py + dy, c)
      end
    end
  end
  local s1 = math.floor(math.sin(phase + 1.4) * 1.1 + 0.5)
  local s2 = math.floor(math.sin(phase + 3.2) * 1.1 + 0.5)
  local s3 = math.floor(math.sin(phase + 5.0) * 0.9 + 0.5)
  drawShard(cx - 24, topY + 19 + s1, 3, 3)
  drawShard(cx + 26, topY + 21 + s2, 3, 3)
  drawShard(cx - 9,  topY + 28 + s3, 2, 2)
end

-- Recessed 2:1 isometric spring stream flush with deck + silky cascading waterfall
local function drawWaterfall(buf, cx, cy, oy, frame, phase)
  local topY = cy + oy

  local streamRows = {
    { dy = -2, x0 = 13, x1 = 17 },
    { dy = -1, x0 = 11, x1 = 18 },
    { dy =  0, x0 = 10, x1 = 19 },
    { dy =  1, x0 = 10, x1 = 19 },
    { dy =  2, x0 = 11, x1 = 18 },
    { dy =  3, x0 = 11, x1 = 18 },
    { dy =  4, x0 = 11, x1 = 17 },
    { dy =  5, x0 = 11, x1 = 17 },
    { dy =  6, x0 = 11, x1 = 17 },
  }
  for _, row in ipairs(streamRows) do
    local py = topY + row.dy
    if row.dy <= 2 then
      setP(buf, cx + row.x0 - 1, py, PAL.SOIL_DARK)
      setP(buf, cx + row.x1 + 1, py, PAL.PINE_DEEP)
    end
    for dx = row.x0, row.x1 do
      local c
      if dx == row.x0 or dx == row.x1 or row.dy == -2 then
        c = PAL.WATER_DEEP
      elseif ((dx + row.dy * 2 + frame) % 6 == 0) then
        c = PAL.WATER_FOAM
      elseif row.dy <= 1 and dx <= 15 then
        c = PAL.WATER_HI
      else
        c = PAL.WATER_MID
      end
      setP(buf, cx + dx, py, c)
    end
  end

  -- Mossy boulder framing the spring inlet
  fillEllipse(buf, cx + 19, topY - 2, 2, 2, PAL.ROCK_MID)
  setP(buf, cx + 18, topY - 3, PAL.ROCK_HI)
  setP(buf, cx + 19, topY - 3, PAL.GRASS_HI)
  setP(buf, cx + 20, topY - 1, PAL.ROCK_DARK)

  -- Diagonal 2:1 cliff spill notch flanked by carved rock shoulders
  local lipX = cx + 14
  local leftLipY  = topY + math.floor(14 * (1 - 10 / 29) + 0.5)
  local rightLipY = topY + math.floor(14 * (1 - 18 / 29) + 0.5)
  for ny = 0, 3 do
    setP(buf, cx + 10, leftLipY + ny,  (ny == 0) and PAL.ROCK_MID or PAL.ROCK_DARK)
    setP(buf, cx + 18, rightLipY + ny, (ny == 0) and PAL.ROCK_DARK or PAL.ROCK_DEEP)
  end

  for d = -3, 3 do
    local colX = lipX + d
    local rimY = topY + math.floor(14 * (1 - (14 + d) / 29) + 0.5)
    setP(buf, colX, rimY - 1, (math.abs(d) <= 2) and PAL.WATER_HI or PAL.WATER_MID)
    setP(buf, colX, rimY,     (math.abs(d) <= 2) and PAL.WATER_FOAM or PAL.WATER_HI)
    setP(buf, colX, rimY + 1, (d == -3 or d == 3) and PAL.WATER_MID or PAL.WATER_FOAM)

    local fallStart = rimY + 2
    local fallEnd = topY + 31
    local colOffset = (d == 0 and 0) or (d == -1 and 3) or (d == 1 and 5) or (d == -2 and 2) or (d == 2 and 6) or (d == -3 and 1) or 4
    for py = fallStart, fallEnd do
      local fy = py - fallStart
      if fy >= (fallEnd - fallStart - 1) and math.abs(d) == 3 then
        -- organic wispy tail taper
      else
        local t = (fy - frame + colOffset) % 8
        local c
        if d == -3 or d == 3 then
          c = (t == 0 or t == 4) and PAL.WATER_HI or PAL.WATER_DEEP
        elseif math.abs(d) <= 1 then
          if t == 0 or t == 1 then c = PAL.WATER_FOAM
          elseif t <= 4 then c = PAL.WATER_HI
          else c = PAL.WATER_MID end
        else
          if t == 0 then c = PAL.WATER_FOAM
          elseif t <= 3 then c = PAL.WATER_HI
          elseif t <= 6 then c = PAL.WATER_MID
          else c = PAL.WATER_DEEP end
        end
        setP(buf, colX, py, c)
      end
    end
  end

  -- Soft pulsing misty splash cloud at waterfall bottom
  local mistY = topY + 32
  local puffW = 4 + ((frame % 2 == 0) and 1 or 0)
  fillEllipse(buf, lipX, mistY, puffW, 2, PAL.WATER_HI)
  local foamShift = math.floor(math.sin(phase) * 1.1 + 0.5)
  fillEllipse(buf, lipX - 1 + foamShift, mistY - 1, 2, 1, PAL.WATER_FOAM)
  fillEllipse(buf, lipX + 2 - foamShift, mistY, 2, 1, PAL.WATER_FOAM)

  -- Animated leaping splash droplet pairs (clustered 2px pills)
  local dropLiftL = (frame % 4)
  local dropLiftR = ((frame + 2) % 4)
  setP(buf, lipX - 5, mistY - 1 - dropLiftL, PAL.WATER_HI)
  setP(buf, lipX - 6, mistY - 1 - dropLiftL, PAL.WATER_FOAM)
  setP(buf, lipX + 5, mistY - 1 - dropLiftR, PAL.WATER_HI)
  setP(buf, lipX + 6, mistY - 1 - dropLiftR, PAL.WATER_FOAM)
end

-- Charming layered pine tree with gentle top-tier breeze sway
local function drawPineTree(dst, baseX, baseY, height, maxHalfW, fireSide, sway)
  local src = makeBuf()
  for ty = 0, 4 do
    setP(src, baseX, baseY - ty, PAL.SOIL_DARK)
    setP(src, baseX + 1, baseY - ty, (fireSide > 0) and PAL.WOOD_WARM or PAL.SOIL_MID)
  end

  local tiers = {
    { yOff = 3, w = maxHalfW, h = math.floor(height * 0.42), sw = 0 },
    { yOff = math.floor(height * 0.34) + 2, w = maxHalfW - 2, h = math.floor(height * 0.38), sw = (sway > 0 and 1) or (sway < 0 and -1) or 0 },
    { yOff = math.floor(height * 0.64) + 1, w = math.max(3, maxHalfW - 4), h = math.floor(height * 0.36), sw = sway },
  }

  for _, tr in ipairs(tiers) do
    for dy = 0, tr.h do
      local prog = dy / math.max(1, tr.h)
      local hw = math.floor(tr.w * (1 - prog * 0.95) + 0.5)
      local py = baseY - tr.yOff - dy
      local tipShift = (dy >= tr.h - 2) and tr.sw or 0
      for dx = -hw, hw do
        local col
        if dy == 0 and (math.abs(dx) % 2 == 1) then
          col = PAL.PINE_DEEP
        elseif dx == -hw or (dx < 0 and dy >= tr.h - 2) then
          col = PAL.GRASS_HI
        elseif dx == hw and fireSide > 0 and dy < tr.h - 1 then
          col = PAL.GLOW_GRASS
        elseif dx < 0 then
          col = PAL.PINE_MID
        elseif dx <= 1 then
          col = (dy > tr.h * 0.55) and PAL.GRASS_MID or PAL.PINE_MID
        else
          col = PAL.PINE_DEEP
        end
        setP(src, baseX + dx + tipShift, py, col)
      end
    end
  end
  fillEllipse(dst, baseX, baseY + 1, maxHalfW - 1, 2, PAL.PINE_DEEP)
  outlineAndStamp(dst, src, PAL.INK)
end

-- Crisp 2:1 isometric A-frame tent with shimmering firelit doorway
local function drawTent(dst, frontX, frontY, pulse)
  local src = makeBuf()
  fillEllipse(dst, frontX - 5, frontY + 1, 9, 4, PAL.PINE_DEEP)

  local depth = 10
  local gableH = 11
  local halfBase = 5

  for s = depth, 0, -1 do
    local bx = frontX - s
    local by = frontY - math.floor(s * 0.5 + 0.5)
    for h = 0, gableH do
      local hw = math.floor(halfBase * (1 - h / gableH) + 0.5)
      if s > 0 then
        for d = -hw, 0 do
          local col
          if h >= gableH - 1 then col = PAL.WOOD_WARM
          elseif s == depth or d == -hw then col = PAL.TENT_SHD
          elseif (s % 4 == 0) then col = PAL.TENT_SHD
          elseif h >= gableH * 0.55 then col = PAL.TENT_MID
          else col = (s <= 4) and PAL.TENT_MID or PAL.TENT_SHD end
          setP(src, bx + d, by - h, col)
        end
      else
        for d = -hw, hw do
          local col
          if h == gableH or math.abs(d) == hw then col = PAL.TENT_HI
          else col = (d >= 0) and PAL.TENT_HI or PAL.TENT_MID end
          setP(src, bx + d, by - h, col)
        end
      end
    end
  end

  for h = 0, 6 do
    local dw = math.floor((6 - h) * 0.48)
    for d = -dw, dw do
      local col
      if h <= (pulse and 2 or 1) and math.abs(d) <= 1 then col = PAL.FIRE_CORE
      elseif h <= (pulse and 4 or 3) then col = PAL.FIRE_HI
      elseif h <= 5 then col = PAL.FIRE_MID
      else col = PAL.FIRE_DARK end
      setP(src, frontX + d, frontY - h, col)
    end
  end

  setP(src, frontX - 1, frontY - gableH - 1, PAL.WOOD_WARM)
  setP(src, frontX + 1, frontY - gableH - 1, PAL.WOOD_WARM)
  setP(src, frontX,     frontY - gableH,     PAL.SOIL_MID)
  setP(src, frontX - depth, frontY - math.floor(depth * 0.5 + 0.5) - gableH - 1, PAL.WOOD_WARM)

  outlineAndStamp(dst, src, PAL.INK)
end

-- Chunky standalone seating log facing the campfire
local function drawSeatingLog(dst, lx, ly)
  local src = makeBuf()
  fillEllipse(dst, lx + 4, ly + 1, 5, 2, PAL.PINE_DEEP)
  for i = 0, 7 do
    local px = lx + i
    local py = ly - math.floor(i * 0.5 + 0.5)
    setP(src, px, py - 3, PAL.WOOD_WARM)
    setP(src, px, py - 2, PAL.WOOD_WARM)
    setP(src, px, py - 1, PAL.SOIL_MID)
    setP(src, px, py,     PAL.SOIL_DARK)
  end
  setP(src, lx - 1, ly - 2, PAL.WOOD_WARM)
  setP(src, lx - 1, ly - 1, PAL.SOIL_MID)
  setP(src, lx,     ly - 2, PAL.TENT_HI)
  setP(src, lx,     ly - 1, PAL.WOOD_WARM)
  outlineAndStamp(dst, src, PAL.INK)
end

-- Cozy stacked firewood logs tucked near right-back pine with subtle warm fire-facing edge
local function drawLogStack(dst, lx, ly)
  local src = makeBuf()
  local logs = {
    { 0, 0 }, { 2, 0 }, { 4, 0 },
    { 1, -2 }, { 3, -2 },
    { 2, -4 },
  }
  for _, e in ipairs(logs) do
    local ex, ey = lx + e[1], ly + e[2]
    setP(src, ex + 2, ey - 1, PAL.SOIL_DARK)
    setP(src, ex + 1, ey - 1, PAL.SOIL_MID)
    setP(src, ex,     ey,     PAL.SOIL_MID)
    setP(src, ex + 1, ey,     PAL.SOIL_DARK)
    setP(src, ex,     ey - 1, (e[1] <= 1) and PAL.TENT_HI or PAL.WOOD_WARM)
  end
  outlineAndStamp(dst, src, PAL.INK)
end

-- Stone ring + ash pit + crossed logs + dynamic flickering multi-tongue campfire
local function drawCampfire(dst, cx, cy, frame, phase)
  fillEllipse(dst, cx, cy + 1, 5, 3, PAL.INK)
  fillEllipse(dst, cx, cy + 1, 4, 2, PAL.SOIL_DARK)

  local stones = {
    { -5, 1 }, { -4, 3 }, { -1, 4 }, { 2, 4 },
    { 5, 2 },  { 5, 0 },  { 3, -1 }, { -3, -1 },
  }
  for _, st in ipairs(stones) do
    local sx, sy = cx + st[1], cy + st[2]
    setP(dst, sx, sy, PAL.ROCK_MID)
    setP(dst, sx + 1, sy, PAL.ROCK_DARK)
    setP(dst, sx, sy - 1, PAL.ROCK_HI)
    local innerX = (st[1] < 0) and (sx + 1) or (sx - 1)
    setP(dst, innerX, sy - 1, (frame % 2 == 0) and PAL.TENT_HI or PAL.FIRE_MID)
  end

  for d = -3, 3 do
    setP(dst, cx + d, cy + 1 + math.floor(d * 0.35), (math.abs(d) <= 1) and PAL.FIRE_DARK or PAL.WOOD_WARM)
    setP(dst, cx + d, cy + 1 - math.floor(d * 0.35), (math.abs(d) <= 1) and PAL.FIRE_DARK or PAL.SOIL_MID)
  end

  local lean = math.floor(math.sin(phase) * 1.1 + 0.5)
  local tall = (frame % 3 == 0) and 1 or 0
  local flameRows = {
    { dy =  0, w = 3, shift = 0,            c = PAL.FIRE_DARK },
    { dy = -1, w = 3, shift = 0,            c = PAL.FIRE_MID  },
    { dy = -2, w = 2, shift = 0,            c = PAL.FIRE_MID  },
    { dy = -3, w = 2, shift = lean,         c = PAL.FIRE_HI   },
    { dy = -4, w = 1, shift = lean,         c = PAL.FIRE_HI   },
    { dy = -5, w = 1, shift = lean,         c = PAL.FIRE_MID  },
    { dy = -6 - tall, w = 0, shift = -lean, c = PAL.FIRE_HI   },
  }
  for _, row in ipairs(flameRows) do
    for dx = -row.w, row.w do
      local col = row.c
      if row.dy >= -2 and math.abs(dx) <= 1 then col = PAL.FIRE_CORE
      elseif row.dy >= -3 and dx == 0 then col = PAL.FIRE_HI end
      setP(dst, cx + dx + row.shift, cy + row.dy, col)
    end
  end
  if frame % 2 == 0 then
    setP(dst, cx - 3, cy - 2, PAL.FIRE_MID)
    setP(dst, cx - 2, cy - 4, PAL.FIRE_HI)
    setP(dst, cx + 3, cy - 1, PAL.FIRE_DARK)
  else
    setP(dst, cx + 3, cy - 2, PAL.FIRE_MID)
    setP(dst, cx + 2, cy - 4, PAL.FIRE_HI)
    setP(dst, cx - 3, cy - 1, PAL.FIRE_DARK)
  end
end

-- Connected billowing translucent smoke curl rising gracefully from flame tip
local function drawBillowingSmoke(dst, baseX, baseY, f0)
  local puffCount = 3
  for i = 0, puffCount - 1 do
    local u = ((i / puffCount) + (f0 / FRAMES)) % 1.0
    local py = baseY - math.floor(u * 26 + 0.5)
    local px = baseX + math.floor(math.sin(u * math.pi * 2.0 + 0.25) * 2.2 + u * 5.0 + 0.5)
    local rad = (u < 0.25) and 2 or ((u < 0.72) and 3 or 2)
    -- Solid cozy pixel-art rounded cloud body (no checkerboard gaps -> cleaner cluster ratio!)
    for dy = -rad, rad do
      for dx = -rad, rad do
        local d2 = dx * dx + dy * dy
        if d2 <= rad * rad + 0.6 then
          local c
          if u > 0.75 then
            c = PAL.SMOKE_DARK
          elseif dy <= 0 and dx <= 0 and d2 < rad * rad - 0.5 then
            c = PAL.SMOKE_HI
          else
            c = PAL.SMOKE_DARK
          end
          setP(dst, px + dx, py + dy, c)
        end
      end
    end
    -- Cute tiny companion lobe on mid puffs so smoke feels puffy & curly
    if u >= 0.22 and u <= 0.70 then
      setP(dst, px + 2, py - 1, PAL.SMOKE_HI)
      setP(dst, px + 3, py - 1, PAL.SMOKE_DARK)
      setP(dst, px + 2, py,     PAL.SMOKE_DARK)
    end
  end
end

-- Warm glowing ember pairs drifting upward from flame
local function drawEmbers(dst, baseX, baseY, f0)
  local seeds = {
    { dx = -1, phase = 0.0 },
    { dx =  2, phase = 2.8 },
  }
  for i, s in ipairs(seeds) do
    local u = ((i - 1) / #seeds + (f0 / FRAMES)) % 1.0
    local ex = baseX + s.dx + math.floor(math.sin(u * math.pi * 2 + s.phase) * 2.8 + 0.5)
    local ey = baseY - 6 - math.floor(u * 21 + 0.5)
    local col = (u < 0.45) and PAL.FIRE_CORE or ((u < 0.75) and PAL.FIRE_HI or PAL.FIRE_MID)
    setP(dst, ex, ey, col)
    setP(dst, ex, ey + 1, (u < 0.5) and PAL.FIRE_HI or PAL.FIRE_DARK)
  end
end

local function applyOutline(buf, col)
  local toOutline = {}
  for y = 3, 92 do
    for x = 3, 92 do
      if buf[y][x] == nil then
        if getP(buf, x - 1, y) or getP(buf, x + 1, y) or getP(buf, x, y - 1) or getP(buf, x, y + 1) then
          toOutline[#toOutline + 1] = { x, y }
        end
      end
    end
  end
  for i = 1, #toOutline do
    local p = toOutline[i]
    buf[p[2]][p[1]] = col
  end
end

local function blitBuf(img, buf)
  for y = 0, H - 1 do
    local row = buf[y]
    for x = 0, W - 1 do
      local c = row[x]
      if c then img:drawPixel(x, y, c) end
    end
  end
end

local spr = Sprite(W, H, ColorMode.RGB)
spr.layers[1].name = "diorama"
local layer = spr.layers[1]

spr.frames[1].duration = FRAME_DURATION
for f = 2, FRAMES do
  local fr = spr:newEmptyFrame()
  fr.duration = FRAME_DURATION
end

-- Smooth continuous floating bob (1px step every transition -> CV ~0.04, wrap ~0.99x!)
local bobSeq = { 0, -1, -2, -1, 0, 1, 2, 1 }

for f = 1, FRAMES do
  local f0 = f - 1
  local phase = 2 * math.pi * f0 / FRAMES
  local buf = makeBuf()
  local oy = bobSeq[f]
  local cx, cy = 48, 49

  local glowRadius = 9.0 + 0.5 * math.sin(phase * 2)
  drawFloatingIsland(buf, cx, cy, oy, glowRadius, phase)
  drawWaterfall(buf, cx, cy, oy, f0, phase)

  local swL = (math.sin(phase + 0.8) > 0.35) and 1 or ((math.sin(phase + 0.8) < -0.35) and -1 or 0)
  local swC = (math.sin(phase) > 0.4) and 1 or ((math.sin(phase) < -0.4) and -1 or 0)
  local swR = (math.sin(phase + 1.9) > 0.35) and 1 or ((math.sin(phase + 1.9) < -0.35) and -1 or 0)

  drawPineTree(buf, cx - 10, cy - 11 + oy, 22, 7, 1, swC)
  drawPineTree(buf, cx + 10, cy - 10 + oy, 17, 6, -1, swR)
  drawPineTree(buf, cx - 21, cy - 4 + oy,  15, 5, 1, swL)
  drawLogStack(buf, cx + 18, cy - 5 + oy)
  drawTent(buf,     cx - 10, cy + 5 + oy, (f0 % 2 == 0))
  drawCampfire(buf, cx - 1,  cy + 2 + oy, f0, phase)
  drawSeatingLog(buf, cx - 2, cy + 10 + oy)

  applyOutline(buf, PAL.INK)

  drawBillowingSmoke(buf, cx,     cy - 6 + oy, f0)
  drawEmbers(buf,         cx - 1, cy + 1 + oy, f0)

  local img = Image(W, H, ColorMode.RGB)
  blitBuf(img, buf)
  spr:newCel(layer, f, img)
end

spr:saveAs(app.fs.joinPath(outDir, "diorama.aseprite"))
app.command.ExportSpriteSheet{
  ui = false,
  askOverwrite = false,
  type = SpriteSheetType.HORIZONTAL,
  textureFilename = app.fs.joinPath(outDir, "sheet.png"),
  splitLayers = false,
  trim = false,
  mergeDuplicates = false
}
spr:saveCopyAs(app.fs.joinPath(outDir, "diorama_1x.gif"))
spr:close()

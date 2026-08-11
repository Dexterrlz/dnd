Add-Type -AssemblyName System.Drawing

$pack = "C:\Users\maria\Desktop\Work\dungeon-multiplayer\2D Pixel Dungeon Asset Pack"
$dest = "C:\Users\maria\Desktop\Work\dungeon-multiplayer\public\assets"
New-Item -ItemType Directory -Force -Path $dest | Out-Null

function Copy4($srcDir, $srcPrefix, $destPrefix) {
  for ($i = 1; $i -le 4; $i++) {
    $src = Join-Path $srcDir ("$srcPrefix" + "_$i.png")
    $out = Join-Path $dest ("$destPrefix" + "_$i.png")
    Copy-Item -Path $src -Destination $out -Force
  }
}

$items = Join-Path $pack "items and trap_animation"

Copy4 (Join-Path $items "chest")        "chest"        "chest"
Copy4 (Join-Path $items "chest")        "chest_open"   "chestopen"
Copy4 (Join-Path $items "mini_chest")   "mini_chest"   "minichest"
Copy4 (Join-Path $items "mini_chest")   "mini_chest_open" "minichestopen"
Copy4 (Join-Path $items "coin")         "coin"         "coin"
Copy4 (Join-Path $items "flasks")       "flasks_1"     "potionred"
Copy4 (Join-Path $items "flasks")       "flasks_2"     "potionblue"
Copy4 (Join-Path $items "flasks")       "flasks_3"     "potiongreen"
Copy4 (Join-Path $items "flasks")       "flasks_4"     "potionpurple"
Copy4 (Join-Path $items "keys")         "keys_1"       "keybronze"
Copy4 (Join-Path $items "keys")         "keys_2"       "keysilver"
Copy4 (Join-Path $items "torch")        "torch"        "torch"
Copy4 (Join-Path $items "torch")        "side_torch"   "sidetorch"
Copy4 (Join-Path $items "torch")        "candlestick_1" "candlestick"
Copy4 (Join-Path $items "flag")         "flag"         "flag"
Copy4 (Join-Path $items "box_1")        "box_1"        "box1"
Copy4 (Join-Path $items "box_2")        "box_2"        "box2"
Copy4 (Join-Path $items "mini_box_1")   "mini_box_1"   "minibox1"
Copy4 (Join-Path $items "mini_box_2")   "mini_box_2"   "minibox2"
Copy4 (Join-Path $items "peaks")        "peaks"        "peak"
Copy4 (Join-Path $items "arrow")        "arrow"        "arrow"
Copy4 (Join-Path $items "flamethrower") "flamethrower_1" "flamethrower1"
Copy4 (Join-Path $items "flamethrower") "flamethrower_2" "flamethrower2"

$charAnim = Join-Path $pack "Character_animation"

Copy4 (Join-Path $charAnim "priests_idle\priest1\v1")  "priest1_v1"   "priest1"
Copy4 (Join-Path $charAnim "priests_idle\priest2\v1")  "priest2_v1"   "priest2"
Copy4 (Join-Path $charAnim "priests_idle\priest3\v1")  "priest3_v1"   "priest3"
Copy4 (Join-Path $charAnim "monsters_idle\skeleton1\v1") "skeleton_v1"  "skeleton1"
Copy4 (Join-Path $charAnim "monsters_idle\skeleton2\v1") "skeleton2_v1" "skeleton2"
Copy4 (Join-Path $charAnim "monsters_idle\vampire\v1")   "vampire_v1"   "vampire"
Copy4 (Join-Path $charAnim "monsters_idle\skull\v1")     "skull_v1"     "skull"

Write-Output "Copied item/character sprite frames."

# ---- slice terrain tiles out of the tileset spritesheet ----
$tileset = Join-Path $pack "character and tileset\Dungeon_Tileset.png"
$src = [System.Drawing.Image]::FromFile($tileset)

function CropTile($col, $row, $outName) {
  $bmp = New-Object System.Drawing.Bitmap 16, 16
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.DrawImage($src, (New-Object System.Drawing.Rectangle 0, 0, 16, 16), (New-Object System.Drawing.Rectangle ($col*16), ($row*16), 16, 16), [System.Drawing.GraphicsUnit]::Pixel)
  $bmp.Save((Join-Path $dest $outName), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}

CropTile 2 2 "tile_floor.png"
CropTile 0 2 "tile_wall.png"               # muro verticale generico (lato sinistro/destro)
CropTile 2 0 "tile_wall_top.png"           # muro con pavimento a SUD (bordo superiore stanza)
CropTile 2 4 "tile_wall_bottom.png"        # muro con pavimento a NORD (bordo inferiore stanza)
CropTile 0 4 "tile_wall_corner_bl.png"     # angolo: pavimento a NORD ed EST
CropTile 5 4 "tile_wall_corner_br.png"     # angolo: pavimento a NORD e OVEST
CropTile 8 3 "tile_door.png"
CropTile 7 4 "tile_stairs.png"

$src.Dispose()
Write-Output "Sliced terrain tiles from Dungeon_Tileset.png."

$count = (Get-ChildItem $dest -Filter *.png).Count
Write-Output "Total files in public/assets: $count"

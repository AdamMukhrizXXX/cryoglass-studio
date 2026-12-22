# CryoGlass — Preview Model 3D

Suite pratonton model 3D berasaskan pelayar dengan tema **Liquid Glass** bergaya *Cryogenic Launcher*. Dibina dengan **three.js r188**, ia memuat dan memaparkan pelbagai format 3D secara masa nyata, lengkap dengan ruang kerja **Studio** dan halaman khas untuk pratonton **muka eFootball**.

## Laman Langsung

> **https://adammukhrizxxx.github.io/cryoglass-studio/**

| Halaman | Pautan |
| --- | --- |
| Utama | https://adammukhrizxxx.github.io/cryoglass-studio/ |
| Studio | https://adammukhrizxxx.github.io/cryoglass-studio/studio.html |
| Face eFootball | https://adammukhrizxxx.github.io/cryoglass-studio/face.html |

## Ciri Utama

- **Viewer 3D masa nyata** — renderer WebGL dengan tone mapping ACES, bloom dan bayang lembut.
- **Sokongan pelbagai format** — GLB, glTF, OBJ (+MTL), FBX, STL, PLY, USDZ, USD dan VRM.
- **Persekitaran IBL prosedural** — preset Cryogenic, Studio, Glacier, Aurora Dusk dan Deep Night.
- **Kawalan studio** — pencahayaan, exposure, keamatan persekitaran, kamera (depan/sisi/atas/iso), grid, wireframe, bayang dan screenshot resolusi 2×.
- **Ruang kerja Studio** — seret & lepas fail, muat dari URL, statistik model (mesh, vertices, triangles, materials, animasi, dimensi) dan demo terbina dalam.
- **Halaman Face eFootball** — khusus untuk fail **.GLB / .glTF / .EFP** dengan paparan potret dan metadata EFP.
- **Tema Liquid Glass premium** — kaca kabur, sheen, aurora dan aksen cyan *cryogenic*.
- **Responsif & boleh diakses** — sokongan papan kekunci, `focus-visible`, `prefers-reduced-motion` dan label ARIA.

## Format Disokong

| Kategori | Format |
| --- | --- |
| glTF | `.glb`, `.gltf`, `.vrm` |
| Poligon | `.obj` (+`.mtl`), `.fbx` |
| Mesh | `.stl`, `.ply` |
| USD | `.usdz`, `.usd` |
| EFP (halaman Face) | `.efp` |

> **Nota EFP:** Kontena `.efp` eFootball tidak dispesifikasikan secara awam. Repo ini melaksanakan **kontena EFP v1** yang didokumentasi sendiri serta pengesanan heuristik untuk pakej yang menyimpan muatan GLB/OBJ di bawah nama `.efp`. Fail proprietari yang tidak dikenali akan dilaporkan dengan mesej jelas.

## Struktur Projek

```
.
├── index.html            # Halaman pendaratan + viewer hero
├── studio.html           # Ruang kerja Studio
├── face.html             # Pratonton muka eFootball (GLB / glTF / EFP)
└── assets
    ├── css
    │   └── theme.css     # Sistem reka bentuk Liquid Glass "Cryogenic"
    └── js
        ├── app.js        # Helper UI dikongsi (toast, nav, dropzone, format)
        ├── viewer.js     # Teras ModelViewer three.js
        ├── demo.js       # Model demo (Cryo Orb, Kristal)
        ├── efp.js        # Pembaca & penjana kontena EFP
        ├── hero.js       # Viewer mini halaman utama
        ├── studio.js     # Pengawal halaman Studio
        └── face.js       # Pengawal halaman Face eFootball
```

## Jalankan Secara Tempatan

Projek ini laman statik sepenuhnya — tiada langkah binaan diperlukan.

```bash
# Dari akar projek
python3 -m http.server 8080
```

Kemudian buka <http://localhost:8080/> dalam pelayar.

> Gunakan pelayan HTTP (bukan `file://`) kerana modul ES dan importmap memerlukan konteks selamat.

## Teknologi

- [three.js](https://threejs.org/) r188 (melalui CDN `unpkg` + `importmap`)
- HTML, CSS dan JavaScript modul ES (tanpa rangka kerja)
- Muat naik melalui GitHub Pages (cabang `main`)

## Lesen

Tiada lesen dinyatakan. Hubungi pemilik repositori untuk kegunaan semula.

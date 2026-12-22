<div align="center">

# CryoGlass Studio

**Suite pratonton model 3D dalam pelayar — bertema Liquid Glass "Cryogenic".**

[![three.js](https://img.shields.io/badge/three.js-r188-000000?logo=three.js&logoColor=white)](https://threejs.org/)
![WebGL](https://img.shields.io/badge/WebGL-2.0-990000?logo=webgl&logoColor=white)
![Vanilla JS](https://img.shields.io/badge/vanilla-ES%20modules-f7df1e?logo=javascript&logoColor=black)
[![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-live-2ea44f?logo=github&logoColor=white)](https://adammukhrizxxx.github.io/cryoglass-studio/)
![License](https://img.shields.io/badge/license-belum%20ditetapkan-lightgrey)

</div>

Suite pratonton 3D sepenuhnya di sisi klien, dibina dengan **three.js r188**. Muat, periksa dan
pamerkan aset 3D terus dalam pelayar — lengkap dengan ruang kerja **Studio**, halaman potret
**Face Football73**, hab **Create Face**, dan alat **Convert Face** yang membongkar fail muka
**PES 2019 / 2020 / 2021** daripada kontena **CPK** kepada **GLB**.

> **Laman langsung → [adammukhrizxxx.github.io/cryoglass-studio](https://adammukhrizxxx.github.io/cryoglass-studio/)**

---

## Halaman

| Halaman | Peranan | Pautan |
| :--- | :--- | :--- |
| **Utama** | Pendaratan + viewer hero 3D | [buka](https://adammukhrizxxx.github.io/cryoglass-studio/) |
| **Studio** | Ruang kerja penuh: drop/URL, statistik, eksport GLB | [buka](https://adammukhrizxxx.github.io/cryoglass-studio/studio.html) |
| **Face Football73** | Pratonton potret muka + tattoo + GLB/EFP | [buka](https://adammukhrizxxx.github.io/cryoglass-studio/face.html) |
| **Create Face** | Tangkapan 4 sudut → RealityScan → Mixamo → GLB | [buka](https://adammukhrizxxx.github.io/cryoglass-studio/create.html) |
| **Convert Face** | ZIP / CPK → auto-detect → ekstrak → GLB | [buka](https://adammukhrizxxx.github.io/cryoglass-studio/convert.html) |

---

## Ciri Utama

<table>
<tr><td width="50%" valign="top">

### Rendering
- **Viewer masa nyata** — ACES tone mapping, bloom halus, bayang lembut.
- **IBL prosedural** — preset *Cryogenic, Studio, Glacier, Aurora Dusk, Deep Night*.
- **Panel kawalan penuh** — pencahayaan, exposure, keamatan env, grid, wireframe, bayang.
- **Kamera pintar** — preset depan / sisi / atas / iso + auto-frame.

</td><td width="50%" valign="top">

### Aliran kerja
- **Studio** — drop & lepas, muat dari URL, statistik mesh penuh, screenshot 2×.
- **Face Football73** — potret kepala, tattoo PNG (latar dibuang automatik, disimpan dalam LocalStorage).
- **Create Face** — hab panduan tangkapan 4 sudut + pipeline automasi → **GLB**.
- **Convert Face** — bongkar **ZIP / face.cpk**, auto-detect fail, tukar ke **GLB**.

</td></tr>
</table>

- **Tema Liquid Glass** — kaca kabur, sheen specular, aurora dan aksen cyan *cryogenic*.
- **Responsif & boleh diakses** — sokongan papan kekunci, `focus-visible`, `prefers-reduced-motion`, label ARIA.
- **100% dalam pelayar** — tiada pemasangan, tiada muat naik ke pelayan.

---

## Convert Face — ZIP → GLB (PES / eFootball)

Alat **sebenar** (bukan mock) untuk mengekstrak muka **PES 2019 / 2020 / 2021** yang boleh
dipakai di **eFootball73**. Lepaskan satu ZIP, dan ia memproses setiap lapisan format:

```text
  ZIP  ──►  unzip (EOCD + ZIP64 + DEFLATE)
   │
   ├─►  face.cpk / face_cpk ──► CPK ► UTF ► TOC / ITOC ► CRILAYLA
   │
   └─►  auto-detect (magic number, bukan nama fail)
          ├─ .fmdl  ──►  geometri (posisi, UV)  ──►  THREE.Group
          ├─ .ftex  ──►  (+ .ftexs)  ──►  .dds
          ├─ .dds   ──►  DXT1/DXT3/DXT5 ──► RGBA (pratonton)
          └─ .glb   ──►  dimuat terus
                        │
                        └──►  padan tekstur  ──►  GLTFExporter  ──►  .glb
```

- **Auto-detect melalui tanda sihir** — jadi nama berhash/nombor dalam `face.cpk` tetap dipulihkan.
- **Senarai ekstrak** — setiap fail dikesan boleh dimuat turun satu per satu atau sekali gus.
- **Pratonton terus** — model dipaparkan dalam viewport sebelum dieksport sebagai GLB.

> Parser binari dibina daripada sumber rujukan sebenar (CriPakTools, Blender ImportFMDL,
> Atvaark FtexTool) dan **disahkan secara fungsional** — bukan simulasi.

---

## Format Disokong

| Kategori | Format |
| :--- | :--- |
| **glTF** | `.glb`, `.gltf`, `.vrm` |
| **Poligon** | `.obj` (+ `.mtl`), `.fbx` |
| **Mesh** | `.stl`, `.ply` |
| **USD** | `.usdz`, `.usd` |
| **Face Football73** | `.efp` |
| **Sumber PES (Convert Face)** | `.zip`, `.cpk`, `.fmdl`, `.ftex` (+ `.ftexs`), `.dds` |

> **Nota EFP** — Kontena `.efp` eFootball tidak dispesifikasikan secara awam. Repo ini
> melaksanakan **kontena EFP v1** yang didokumentasi sendiri serta pengesanan heuristik untuk
> pakej yang menyimpan muatan GLB/OBJ di bawah nama `.efp`. Fail proprietari yang tidak dikenali
> akan dilaporkan dengan mesej jelas.

---

## Struktur Projek

```text
.
├── index.html          # Pendaratan + viewer hero
├── studio.html         # Ruang kerja Studio
├── face.html           # Pratonton muka Football73 (GLB / glTF / EFP)
├── create.html         # Create Face — 4 sudut + pipeline RealityScan/Mixamo
├── convert.html        # Convert Face — ZIP/CPK → auto-detect → GLB
└── assets
    ├── css
    │   └── theme.css   # Sistem reka bentuk Liquid Glass "Cryogenic"
    └── js
        ├── app.js      # Helper UI dikongsi (toast, nav, dropzone, format)
        ├── viewer.js   # Teras ModelViewer three.js (+ eksport GLB)
        ├── demo.js     # Model demo (Cryo Orb, Kristal)
        ├── efp.js      # Pembaca & penjana kontena EFP
        ├── pes.js      # Parser format PES: ZIP, CPK, UTF, CRILAYLA, FMDL, FTEX, DDS
        ├── hero.js     # Viewer mini halaman utama
        ├── studio.js   # Pengawal halaman Studio
        ├── tattoo.js   # Tattoo Studio (DecalGeometry + PNG + LocalStorage)
        ├── face.js     # Pengawal halaman Face Football73
        ├── create.js   # Pengawal halaman Create Face
        └── convert.js  # Pengawal halaman Convert Face
```

---

## Jalankan Secara Tempatan

Projek ini laman statik sepenuhnya — tiada langkah binaan.

```bash
# Dari akar projek
python3 -m http.server 8080
```

Kemudian buka <http://localhost:8080/>. Gunakan pelayan HTTP (bukan `file://`) kerana modul ES
dan `importmap` memerlukan konteks selamat.

---

## Teknologi

| Lapisan | Pilihan |
| :--- | :--- |
| **3D** | [three.js](https://threejs.org/) r188 (CDN `unpkg` + `importmap`) |
| **Bahasa** | HTML · CSS · JavaScript modul ES (tanpa rangka kerja) |
| **Hos** | GitHub Pages (cabang `main`) |
| **Pelayar** | `DecompressionStream` asli untuk DEFLATE/zlib · `GLTFExporter` untuk eksport |

---

## Lesen

Tiada lesen dinyatakan. Hubungi pemilik repositori untuk kegunaan semula.

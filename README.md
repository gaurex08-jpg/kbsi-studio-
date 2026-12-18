# KBSI STUDIO MAX

Web-based Unity Asset Bundle & Serialized Assets Studio (ported from UABEA PC software to Next.js + TypeScript + Supabase).

## Features

- **UnityFS Bundle Workbench**: Open `.unity3d` / `.bundle` / `.split0+.split1+...` files, decompress `LZ4` / `LZ4HC` / `LZMA`, export single entries or `.zip` archive of all files, import/replace/rename/remove entries, and recompress (`LZ4`, `LZ4HC`, `LZMA`, or `Uncompressed`).
- **Assets Info Studio**: Full asset DataGrid with sorting, wildcard name search (`Ctrl+F` / `F3`), Go To (`Ctrl+G`), Type filter (`Ctrl+E`), Add Asset (`Ctrl+N`), Remove Asset, Container path resolution, and live Inspector sidebar.
- **TypeTree & TPK ClassDatabase**: Bundled `classdata.tpk` (398 Unity classes across Unity 3.4 – 6000.0) for stripped assets, plus embedded TypeTree inspector, General Header inspector, External Dependencies editor (Add/Edit/Remove/Move), and MonoScript viewer (`F4`).
- **Data Tree & Live Editor**: Expandable color-coded `AssetValueNode` tree with `PPtr` `Visit Asset` navigation, live UABE Text Dump (`.txt`) & JSON Dump (`.json`) editor with binary recompiler, plus Raw `.dat` & Dump batch `.zip` Import/Export.
- **Scene Hierarchy (`F8`)**: Interactive `Transform` / `RectTransform` GameObject hierarchy with live Component inspector.
- **Plugins Suite**:
  - **Texture2D Studio**: Live Canvas preview, PNG/TGA single & batch `.zip` export, image replacement (`PNG`/`JPG`/`WebP`), format encoding (`RGBA32`, `RGB24`, `ARGB32`, `BGRA32`, `DXT1`, `DXT5`, `RGB565`, `RGBA4444`, `R8`, `Alpha8`), `.resS` streaming support, and texture settings editor.
  - **TextAsset Editor**: Live UTF-8 text editor + `.txt` import/export.
  - **AudioClip Studio**: FSB5/WAV/OGG/MP3 extraction, in-browser audio playback, and export.
  - **Font Studio**: Live `FontFace` specimen preview + `.ttf`/`.otf` import/export.
- **EMIP Mod Maker**: Create and apply `.emip` mod installer packages.
- **Supabase Auth, Cloud Vault & Admin Portal**:
  - `/login` — Email/password Sign In & Account Creation (`@supabase/ssr`).
  - `/projects` — Cloud Vault for saving and sharing workspace snapshots.
  - `/admin` — Role-protected Admin Dashboard (Users & Roles, License Keys generator, Studio Settings, Cloud Vault moderation, Audit Logs).

## Deploy on Vercel

Add these Environment Variables in your Vercel Project Settings:

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
```

First-time Admin setup: the very first account registered via `/login` is automatically assigned the `admin` role in `public.profiles`.

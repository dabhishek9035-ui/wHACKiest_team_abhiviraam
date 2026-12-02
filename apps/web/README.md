# Pengu landing page (React)

React + Vite version of `website/index.html`. The original page in `website/` is unchanged.

```powershell
cd frontend
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in frontend/dist
```

- `src/components/` has one component per page section.
- `src/journey.js` is the original canvas engine from `website/journey.js`, wrapped as `startJourney()` and started once from `App.jsx`.
- `public/assets/` holds the GIFs and sprite sheets.
- To add the demo video, set `DEMO_VIDEO` in `src/components/Demo.jsx`.

This folder is outside the pnpm workspace on purpose, so use npm here.

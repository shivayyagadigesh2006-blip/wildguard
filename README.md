<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/6279c42a-3d8f-4689-8548-e983e9edb24e

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Optionally set `ML_DETECTION_URL` and `ML_DETECTION_API_KEY` in `.env.local`
   to connect a model endpoint. The endpoint receives
   `{"imageBase64":"...","mimeType":"image/jpeg"}` and returns
   `{"frameSummary":"...","detections":[...]}`.
3. Run the app:
   `npm run dev`

## Python PyTorch Mobile backend

The app includes a FastAPI PyTorch Mobile classification service. Install and run it:

```bash
python -m pip install -r python_backend/requirements.txt
npm run dev:backend
```

Place `best_wild_animal_classifier_mobile.ptl` in the project root and class names at
`labels.txt` (one label per line), then set `.env.local`:

```env
ML_DETECTION_URL="http://localhost:8000/detect"
PYTORCH_MODEL_PATH="./best_wild_animal_classifier_mobile.ptl"
PYTORCH_LABELS_PATH="./labels.txt"
```

The Python service exposes `POST /detect` for
`{"imageBase64":"...","mimeType":"image/jpeg"}` and `GET /health`.
# wildguard
# wildguard

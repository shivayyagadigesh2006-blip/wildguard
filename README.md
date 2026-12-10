<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# WildGuard AI — Wildlife Detection & Conservation Observatory

WildGuard AI pairs a **React + Vite** frontend with a **Python Flask** backend. A custom ML model (`backend/models/` or `ANIMAL_MODEL_PATH`) classifies animal species and models that support object localization return bounding boxes. The project operates without a cloud AI API key.

The monitoring dashboard includes a Leaflet map using OpenStreetMap tiles. It requests browser geolocation when you start the camera or select an image; detections are mapped only when location is available. Coordinates remain in the current browser session and are not sent to the backend. Allow location access in the browser to enable mapping.

## Run Locally

**Prerequisites:** Node.js and Python 3.10+

1. **Install frontend dependencies:**
   ```bash
   npm install
   ```
2. **Install Python Flask backend dependencies:**
   ```bash
   pip install -r backend/requirements.txt
   ```
   This installs PyTorch and torchvision, which are required by the bundled `.pth` model.
3. **Configure MongoDB (optional):**
   Copy `.env.example` to `.env`, then set `MONGODB_URI` to a newly rotated MongoDB
   Atlas connection string and optionally set `MONGODB_DATABASE`. Keep `.env` private;
   it is git-ignored. On backend startup, the app idempotently seeds the complete
   wildlife guide JSON, species catalog, and available local species photos. Photo
   binaries are stored in MongoDB GridFS. Guide species without a photo in the project
   assets remain without one; the JSON guide itself contains no image files.
4. **Add your animal detection/classification model:**
   Place your model (`.pt` YOLO/PyTorch, `.onnx`, `.pth`, `.h5`, `.keras`, or `backend/custom_model.py`) inside `backend/models/` or set `ANIMAL_MODEL_PATH` in `.env`. See `backend/models/README.md` for details.
5. **Start the Python Flask backend (port 5000):**
   ```bash
   python backend/app.py
   ```
6. **Start the Vite frontend (port 3001, proxied to Flask `/api`):**
   ```bash
   npm run dev
   ```

Open `http://localhost:3001`. Detection history is loaded from MongoDB when configured;
otherwise, the dashboard shows session-only detections.

Species entries without a stored photo lazily request a Wikipedia thumbnail using the
common or scientific name. In the species dossier, the image links to its article source.

When MongoDB is configured, each successful detection frame is stored as one detection
record with all detected animals, plus its image in GridFS. The dashboard loads up to the
100 most recent detection records from MongoDB when opened. Automatic camera polling can
create many records and images.

The bundled `best_wild_animal_classifier_b3.pth` is an image classifier: it predicts a
species for a whole image and does not localize animals itself. For this bundled
classifier, the backend uses a pretrained torchvision Faster R-CNN animal detector to
find individual animal regions, then classifies each crop with the wildlife classifier.
The first detection may download the detector weights if they are not already cached.
This generic detector covers common COCO animal classes; for broader wildlife species
and more reliable localization, configure a wildlife-trained object-detection model
(such as YOLO) in `backend/models/`. Classification confidence depends on the model's
training data and image quality.

## Offline wildlife knowledge retrieval

Each detected species card includes a question panel backed by a local retrieval-based
knowledge endpoint (`POST /api/wildlife/knowledge`). It searches the wildlife field guide
and species catalog, then assembles an answer from the most relevant stored facts and
returns the source names. When MongoDB is configured, retrieval uses the seeded MongoDB
species and animal-guide records; otherwise it reads the local JSON files. No external
LLM or API key is used, so answers are limited to information present in those sources.

## Deploy to Render

The repository includes a Render Blueprint and Dockerfile for deploying the web app and
Flask API together. In Render, create a **Blueprint** from this GitHub repository and
select the `render.yaml` file. The service uses Render's Free plan (512 MB RAM) and
includes a CPU-only ONNX Runtime copy of the bundled classifier. The deployment-only
ONNX model was converted from the same PyTorch checkpoint; local development is unchanged.

The Free-plan configuration runs one Gunicorn worker and one request thread, disables the
additional Faster R-CNN localization model, and downsizes JPEG uploads to a 1024-pixel
maximum edge. Non-JPEG images above 8 megapixels are rejected with HTTP 413. These limits
keep the memory footprint below the Free-plan limit in local inference checks. On this
plan, detections classify the whole image and do not provide localized animal boxes.
An Android-style 10.7 MB base64 detection request peaked at about 225 MB RSS locally;
monitor Render's memory metrics after deployment because its runtime may differ.

The service's `/api/health` endpoint is used for deployment health checks. Render Free
services may sleep after inactivity, and their local filesystem is ephemeral. Configure
`MONGODB_URI` and optionally `MONGODB_DATABASE` in the Render dashboard if detection
history and photo persistence are needed; do not put database credentials in the
repository. Without MongoDB, detection history is session-only.

The browser app and API are served from the same Render URL. To use the Android app with
the deployed backend, set `VITE_API_BASE_URL` to that HTTPS URL when building the Android
client, then rebuild and reinstall it.

## Android application

The Android client is the existing React application packaged with Capacitor; the Flask
and MongoDB backend remain unchanged. The Android package ID is
`com.wildguardai.observatory`. Native camera capture/gallery selection and device
geolocation are used on Android, while browser APIs remain the web fallback. The Android
status bar, splash screen, and hardware back button are integrated with the app shell.

### Configure the Android API

Before building the Android app, set `VITE_API_BASE_URL` in the build environment to the
origin of a deployed Flask API, for example `https://api.your-domain.example`. It must be
an HTTPS URL with no username, password, query, or fragment. Vite embeds this value into
the application at build time; rebuilding is required after changing it. The mobile app
does not use the development-only Vite proxy.

Set `CORS_ALLOWED_ORIGINS` on the Flask service to a comma-separated allowlist of the
deployed web origin and `https://localhost` for the Android WebView. The local default
allows the Vite development origins and `https://localhost`. Do not use `*` for a
production deployment.

### Build and open Android

Install the JavaScript dependencies and Python backend dependencies using the local setup
steps above. Android Studio, a compatible JDK, and the Android SDK are also required.

```powershell
npm install
npm run build
npx cap add android
npx cap sync android
npx cap open android
```

`npx cap add android` is only needed the first time. To rebuild after web changes, run
`npm run android:sync`, then build from Android Studio or use the Gradle wrapper:

```powershell
cd android
.\gradlew.bat assembleDebug
```

The debug APK is written to
`android/app/build/outputs/apk/debug/app-debug.apk`. A release APK requires a private
signing key configured in Android Studio/Gradle; do not commit signing keys or passwords.

### Native services and remaining setup

- Camera capture and gallery selection use the Android system UI; chosen images continue
  through the existing 15 MB validation and `POST /api/wildlife/detect` flow. Live video
  streaming continues to use the browser media API.
- Location permission is requested only when the user starts a camera or analyzes an
  image. Coordinates remain in the current app session and are not sent to the backend.
- Push notifications are not configured. They require a Firebase Android app and
  `google-services.json`, plus a secure backend registration/delivery implementation
  using Firebase Admin credentials. No notification feature should be considered active
  until those are configured and tested.
- This application has no login or user-account flow, so authentication was not added.
  The existing upload workflow accepts wildlife images; there is no general PDF/document
  upload endpoint to integrate.
- A production Android build cannot reach the local development backend. Deploy Flask
  behind HTTPS and set `VITE_API_BASE_URL` before building. Real-device camera, location,
  push, and signed-release testing remain separate validation steps.

The earlier `.env.example` contained a real Atlas connection string. It has been replaced
with a placeholder; rotate the Atlas database password before using the deployment.

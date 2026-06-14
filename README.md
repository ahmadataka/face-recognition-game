# Face Greeter Prototype

Face Greeter is a first prototype for a web app that:

- detects a face from the webcam
- enrolls named faces in the browser
- recognizes previously enrolled faces
- speaks a greeting when someone is recognized

## How it works

This prototype runs entirely in the browser:

- webcam access comes from `getUserMedia`
- face detection and face recognition come from `face-api.js`
- saved face descriptors are stored in `localStorage`
- spoken feedback uses the browser's `speechSynthesis` API

## Run locally

Because webcam APIs work best over `http://localhost`, serve the folder with a local web server:

```bash
python3 -m http.server 4173
```

Then open `http://localhost:4173`.

## Prototype flow

1. Start the camera.
2. Type a name.
3. Click `Enroll Face` while the face is visible.
4. Let the app recognize that face and speak a greeting.

## Notes

- This is a prototype, not a production identity system.
- Recognition quality improves when you enroll multiple samples per person.
- The current build loads `face-api.js` and model files from public CDNs, so an internet connection is required.

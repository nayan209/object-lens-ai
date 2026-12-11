# Object Lens

A browser-based object detection app with image upload and live laptop camera detection. It uses TensorFlow.js and COCO-SSD to display labels, confidence scores, and bounding boxes. Images are processed in your browser and are not uploaded.

## Run the app

For webcam access, run the app on `localhost` or an HTTPS website and allow camera access in your browser.

1. Open a terminal in this folder.
2. Run `py -m http.server 8000` (or `python -m http.server 8000`).
3. Open `http://localhost:8000` in Chrome or Edge.
4. Choose **Use laptop camera**. If your browser asks, allow camera access. If there is more than one camera, choose it from the camera menu.

The app now uses the default camera, which works better with laptops, and waits for the camera to deliver a video frame before starting detection. If access fails, close apps such as Teams or Zoom that may be using the camera. The TensorFlow.js runtime and model load from jsDelivr on first use, so an internet connection is required.

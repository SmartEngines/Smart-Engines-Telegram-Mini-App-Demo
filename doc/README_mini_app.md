## Creating a Telegram Mini App with the Smart ID Engine SDK

This guide explains how to create a Telegram mini-app integrated with the Smart ID Engine SDK for real-time document recognition.

The mini-app is a web application linked to a Telegram bot. The process involves:

* <a href="#web-application-creation">Web Application Creation</a>
    * <a href="#project-structure-example">Project Structure Example</a>
    * <a href="#user-interface">User Interface</a>
    * <a href="#camera-integration">Camera Integration</a>
    * <a href="#web-worker-integration">Web Worker Integration</a>
    * <a href="#deployment">Deployment</a>
* <a href="#telegram-bot-creation">Telegram Bot Creation</a>
    * <a href="#bot-registration-and-mini-app-connection">Bot Registration and Mini App Connection</a>
    * <a href="#handling-user-messages">Handling User Messages</a>

* <a href="#updating-the-smart-id-engine-sdk">Updating the Smart ID Engine SDK</a>

## Web Application Creation

### Project Structure Example

The project directory may have the following structure:

```
src/
├── bin/
│   └── simd.nothreads/ (or simd.threads, depending on your version)
│       ├── idengine_wasm.js
│       └── idengine_wasm.wasm
├── worker.js
├── se-func.js
├── app.js
└── index.html
```

Put the `bin` folder, `worker.js` and `se-func.js` to your project folder.
Add your personalized signature to `worker.js` according to `README.html`.

### User Interface

Create the `index.html` file to serve as the interface for the mini application.

To enable real-time image recognition, the page requires the following components:

`video` and `canvas` elements for displaying camera input:

```html
<video id="video" class="video" playsinline muted autoplay></video>
<canvas id="canvas" class="canvas"></canvas>
```

Button to initiate image recognition:
```html
<button id="scan-button" class="button">Scan document</button>
```

Result Display Block for showing recognition output:
```html
<div id="result-wrapper" class="result-wrapper">
  <h2>Scan result</h2>
  <div id="output"></div>
</div>
```

### Camera Integration

Request a video stream from the device's camera in the JavaScript file:
```js
stream = await navigator.mediaDevices
    .getUserMedia({ video: { facingMode: { ideal: "environment" } } })
```

Assign the stream to the video element on the page:
```js
const videoEl = document.querySelector("#video")
videoEl.srcObject = stream
await videoEl.play()
```

This will display the camera feed on the page.

Transfer the video feed to the `canvas` element to enable capturing individual frames for recognition:
```js
const canvasEl = document.querySelector("#canvas")

const ctx = canvasEl.getContext("2d", { willReadFrequently: true })

const animate = function () {
  ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height)
  requestAnimationFrame(animate)
}
animate()
```

### Web Worker Integration

Initialize the web worker and specify the document type to be recognized:
```js
SEWorker = new Worker("./worker.js")

SEWorker.postMessage({
  requestType: "createSession",
  docData: "default:rus.passport.national"
})
```

On button click, capture a frame from the video feed and send it to the worker for recognition:
```js
const scanButtonEl = document.querySelector("#scan-button")

scanButtonEl.addEventListener("click", async () => {
  SEWorker.postMessage({
    requestType: "frame",
    imageData: canvasEl.getContext("2d", { willReadFrequently: true })
      .getImageData(0, 0, canvasEl.width, canvasEl.height)
  })
})
```

Handle the worker's response to display the recognition result on the page.

The result includes text and individual image elements for verification purposes:
```js
SEWorker.onmessage = function (message) {
  switch (message.data.requestType) {
    case "result":
      let result = message.data
      if (Object.keys(result.data).length === 0) {
        console.log("😕 Document not found")
        SEWorker.postMessage({ requestType: "reset" })
        return
      }
      printResult(result)
      canvasHandler.clear(canvasOverlayEl)
      SEWorker.postMessage({ requestType: "reset" })
    break
}
```

### Deployment

To work as mini app, your application should be hosted via HTTPS protocol.

## Telegram Bot Creation

### Bot Registration and Mini App Connection

To register the bot, open the Telegram bot named `@BotFather`.

Use the `/newbot` command to start the bot creation dialog. Enter a name for the bot when prompted. Upon completion, you will receive an API key.

In the bot’s settings, enable the mini app feature and provide the URL where the mini app is hosted.

### Handling User Messages

The bot can be implemented using any preferred technology, such as Node.js with the [node-telegram-bot-api](https://github.com/yagop/node-telegram-bot-api) library.

Integrate the API key obtained from `@BotFather` into the bot’s code to begin development.

The user initiates interaction with the bot by clicking the `Start` button. The bot’s task is to handle this interaction and provide a link to the mini-app in response.

To achieve this, create a handler for the `/start` command that sends a message with a button to open the mini-app:

```js
bot.onText(/\/start/, (msg) => {
  const userId = msg.from.id

  bot.sendMessage(userId, "Open the app:", {
    reply_markup: {
      inline_keyboard: [
        [ { web_app: { url: "https://link.to.your.app" } } ]
      ]
    }
  })
})
```

## Updating the Smart ID Engine SDK

To update the Smart ID Engine SDK, replace files the `bin` folder in your app with the updated WebAssembly module and its JavaScript connector:

```
├── idengine_wasm.wasm
└── idengine_wasm.js
```

Copy your personalized signature to the updated worker.js file and place it in the project directory.
If you have made any changes to the worker, merge them into the new version of the file.

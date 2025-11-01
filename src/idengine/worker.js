/**
 Copyright (c) 2016-2025, Smart Engines Service LLC
 All rights reserved.
 */

"use strict";

(async () => {
  // Main config
  const ENGINE_CONFIG = {
    activationUrl: "put the activation url here",
    mode: "default",
    docTypes: "*", // <- set document mask. For example rus.passport.international
    apiKey: "put your api key here",
    signature: "put your signature here",
  }

  // Get root path relative to worker.js
  const pathname = self.location.pathname
  let ROOT_PATH = pathname.substring(0, pathname.lastIndexOf("/") + 1) // "/dir/dir2/worker.js" return "/dir/dir2/"

  /* importScripts is still the most compatible.
   * Module workers are only supported with iOS15.
   * We don't want to use polyfill for that
   * https://wpt.fyi/results/workers/modules/dedicated-worker-import.any.html?label=master&label=stable&product=chrome&product=firefox&product=safari-14.1.2%20%2815611.3.10.1.7%29
   */

  importScripts(`${ROOT_PATH}se-func.js`)

  // Import getModuleName()
  let MODULE = await getModuleName()

  // Import the relevant global Engine object
  importScripts(`${ROOT_PATH}bin/${MODULE}/idengine_wasm.js`)

  // *_wasm.js files are auto-generated from emscripten
  let module = {
    mainScriptUrlOrBlob: `${ROOT_PATH}bin/${MODULE}/idengine_wasm.js`,
    locateFile: (file) => `${ROOT_PATH}bin/${MODULE}/` + file,
  }

  // Init Wasm module
  const SE = await SmartIDEngine(module)

  // Init recognition engine
  let ENGINE = createEngine(SE, MODULE)

  let spawnedSessionRGBA

  onmessage = async function (msg) {
    switch (msg.data.requestType) {
      case "createSession":
        const data = msg.data.docData.split(":")
        ENGINE_CONFIG.docTypes = data[1]
        ENGINE_CONFIG.mode = data[0]

        try {
          // Global session only for image stream
          spawnedSessionRGBA = createRGBASession(ENGINE, ENGINE_CONFIG)
        } catch (e) {
          errorEmitter({ message: e, SE })
        }

        break

      case "frame":
        // Check session activation
        try {
          // await checkSession(spawnedSessionRGBA, ENGINE_CONFIG)
          const image = ImageFromRGBAbytes(msg.data.imageData, SE)
          const resultFrame = recognizeFrame(image, spawnedSessionRGBA)
          postMessage(resultFrame)
        } catch (e) {
          errorEmitter({ message: e, SE })
        }
        break

      case "file":
        try {
          const fileResult = await recognizeFile(msg.data.imageData, ENGINE, ENGINE_CONFIG, SE)
          postMessage(fileResult)
        } catch (e) {
          errorEmitter({ message: e, SE })
        }
        break

      case "face":
        try {
          const faceResult = await faceMatching(msg.data.faceData, ENGINE, ENGINE_CONFIG, SE)
          postMessage(faceResult)
        } catch (e) {
          errorEmitter({ message: e, SE })
        }
        break

      case "reset":
        spawnedSessionRGBA?.Reset()
        break
    }
  }
})()

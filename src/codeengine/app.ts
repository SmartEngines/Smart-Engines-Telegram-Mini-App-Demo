/**
 Copyright (c) 2016-2025, Smart Engines Service LLC
 All rights reserved.
 */

const cameraSelectEl: HTMLSelectElement = document.querySelector("#camera-select")
const videoEl: HTMLVideoElement = document.querySelector("#video")
const canvasEl: HTMLCanvasElement = document.querySelector("#canvas")
const canvasOverlayEl: HTMLCanvasElement = document.querySelector("#canvas-overlay")
const scanButtonEl: HTMLElement = document.querySelector("#scan-button")
const curtainEl: HTMLElement = document.querySelector("#curtain")
const loaderEl: HTMLElement = document.querySelector("#loader")
const logEl: HTMLElement = document.querySelector("#wasm-log")

let SEWorker
let cameras = []
let activeCameraId
let stream

let status = "⏳ Загрузка..."
let systemError = null

const debug = true

if (debug) {
  document.querySelector("body").classList.add("debug")
}

function logStatus() {
  if (systemError) {
    console.log(systemError)
    logEl.innerHTML = systemError
  } else {
    console.log(status)
    logEl.innerHTML = status
  }
}

logStatus()

// Functions for showing and hiding interface elements
const curtain = {
  show() {
    curtainEl.style.display = "block"
  },

  hide() {
    curtainEl.style.display = "none"
  },
}

const loader = {
  show() {
    loaderEl.style.display = "block"
  },

  hide() {
    loaderEl.style.display = "none"
  },
}

const scanButton = {
  show() {
    scanButtonEl.style.display = "block"
  },

  hide() {
    scanButtonEl.style.display = "none"
  },
}

// Handling the scan button press
scanButtonEl.addEventListener("click", async () => {
  curtain.hide()
  scanButton.hide()
  await switchToCameraByType("rear")
  SEWorker.postMessage(requestFrame())
})

// Application initialization
async function init() {
  try {
    cameras = await getCamerasList()
    activeCameraId = await switchToCameraByType("rear")

    if (!activeCameraId) {
      throw new Error("❌ Не удалось переключиться на камеру по умолчанию.")
    }
  } catch (err) {
    loader.hide()
    systemError = `❌ Камера не обнаружена. ${err.message}`
    logStatus()
    return
  }

  setupCameraSelector(activeCameraId)

  SEWorker = new Worker(`./worker.js?v=${Math.random()}`)

  SEWorker.onmessage = function (message) {
    switch (message.data.requestType) {
      // Handle events from web worker
      case "eventChannel":
        handleWebWorkerEvent(message.data.data)
        break

      // processing scan result
      case "result":
        let result = message.data
        // empty result object means timeout event
        if (Object.keys(result.data).length === 0) {
          status = "😕 Документ не найден"
          logStatus()
          SEWorker.postMessage({ requestType: "reset" })
          curtain.show()
          scanButton.show()
          return
        }

        status = "👍 Документ распознан за " + result.time + " сек."
        logStatus()
        curtain.show()
        scanButton.show()
        printResult(result.data[0])
        scrollToResult()
        // Clear overlay canvas
        canvasHandler.clear(canvasOverlayEl)
        // reset session on result. Overwise you will always get result of latest document every request.
        SEWorker.postMessage({ requestType: "reset" })
        break

      // providing more images for recognition
      case "FeedMeMore":
        console.log("🥝 Feed Me More...", message)
        canvasHandler.draw(message.data, canvasOverlayEl)
        SEWorker.postMessage(requestFrame())
        break
    }
  }
}

init()

// Set the object type for scanning
function setScanType() {
  // Read the object type from the URL parameter
  const scanType = window.location.hash.substring(1)

  const types = {
    qr: "Engine name: barcode",
    bankcard: "Engine name: bank_card",
  }

  // Pass the object type to the web worker for recognition
  SEWorker.postMessage({
    requestType: "createSession",
    docData: types[scanType],
  })

  // Display the sections on the page specific to the given document type
  const scanTypeBlocks = document.querySelectorAll(`.type-${scanType}`)
  scanTypeBlocks.forEach((element: HTMLElement) => (element.style.display = "block"))
}

// Web worker events handler
function handleWebWorkerEvent(eventType) {
  switch (eventType.type) {
    case "ready":
      status = "🟢 Готов сканировать"
      logStatus()
      loader.hide()
      scanButton.show()
      setScanType()
      break

    case "log":
      status = eventType.message
      logStatus()
      break

    case "error":
      systemError = `❌ ${eventType.message}`
      logStatus()
      loader.hide()
      scanButton.show()
      SEWorker.postMessage({ requestType: "reset" })
      break
  }
}

/* Работа с камерами */

// Get the list of cameras
async function getCamerasList() {
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      width: { ideal: 1280 },
      height: { ideal: 960 },
      frameRate: { ideal: 24 },
      facingMode: { ideal: "environment" },
    },
  })

  const track: MediaStreamTrack = stream.getVideoTracks()[0]
  const settings: MediaTrackSettings = track.getSettings()

  await startVideo(settings.deviceId)

  const devices: MediaDeviceInfo[] = await navigator.mediaDevices.enumerateDevices()

  const cameras = devices
    .filter((device) => device.kind === "videoinput")
    .map((device) => {
      return {
        label: device.label,
        deviceId: device.deviceId,
        facingMode: (device.getCapabilities && device.getCapabilities().facingMode) || [],
      }
    })

  if (debug) {
    document.querySelector("#debug-cameras").textContent += `cameras:\n${JSON.stringify(cameras, null, 2)}`
  }

  return cameras
}

// Populate the camera selection dropdown and set the active camera
function setupCameraSelector(activeCameraId) {
  for (const camera of cameras) {
    cameraSelectEl.add(new Option(camera.label, camera.deviceId))
  }

  cameraSelectEl.value = activeCameraId

  if (cameras.length > 1 || debug) {
    cameraSelectEl.style.display = "block"
  }

  cameraSelectEl.addEventListener("change", async (event: Event) => {
    const select = event.target as HTMLSelectElement
    console.log("You selected: ", select.value)
    await initCamera(select.value)
  })
}

// Switch to the video stream from a camera of a specific type: "front" or "rear"
async function switchToCameraByType(type) {
  let cameraId

  switch (type) {
    case "front":
      cameraId = await getFrontCameraId()
      break
    case "rear":
      cameraId = await getRearCameraId()
      break
    default:
      status = "❌ No valid camera type has provided"
      logStatus()
      return
  }

  if (!cameraId) {
    console.log(`${type} camera not found. Falling back to default camera...`)
    cameraId = await getDefaultCameraId()
    type = "default"
  }

  if (!cameraId) {
    return
  }

  await initCamera(cameraId)
  cameraSelectEl.value = cameraId
  return cameraId
}

// Get the deviceId of the front camera
async function getFrontCameraId() {
  const frontCameraKeywords = [
    "front",
    "user",
    "selfie",
    "avant",
    "delantero",
    "frontal",
    "vorne",
    "frontale",
    "anteriore",
    "voor",
    "перед",
    "前面",
    "前置",
  ]

  let frontCamera =
    cameras.find((camera) => camera.facingMode.includes("user")) ||
    cameras.find((camera) => new RegExp(frontCameraKeywords.join("|"), "i").test(camera.label))

  return frontCamera ? frontCamera.deviceId : null
}

// Get the deviceId of the rear camera
async function getRearCameraId() {
  const rearCameraKeywords = ["back", "rear", "зад"]

  let rearCamera =
    cameras.find((camera) => camera.facingMode.includes("environment")) ||
    cameras.find((camera) => new RegExp(rearCameraKeywords.join("|"), "i").test(camera.label))

  return rearCamera ? rearCamera.deviceId : null
}

// Get the deviceId of the first camera in the list
async function getDefaultCameraId() {
  return cameras.length ? cameras[0].deviceId : null
}

// Display the video stream from the camera by deviceId on the page
async function initCamera(deviceId: string) {
  console.log(`Инициализация камеры ${deviceId}`)

  if (deviceId === activeCameraId) {
    console.log(`Камера ${deviceId} уже инициализирована`)
    return
  }

  const constraints = {
    audio: false,
    video: {
      width: { ideal: 1280 },
      height: { ideal: 960 },
      frameRate: { ideal: 24 },
      deviceId,
    },
  }

  // Stop the video stream
  function stopStream() {
    console.log("Остановка видеопотока...")
    stream.getTracks().forEach((track: MediaStreamTrack) => track.stop())
    stream = null
    videoEl.pause()
    videoEl.srcObject = null
    videoEl.load()
    console.log("✅ Видеопоток остановлен")
  }

  // Wait for the video stream for a specified time.
  // On Android, getUserMedia sometimes hangs, so the wait should be aborted by a timeout.
  async function getUserMediaWithTimeout(constraints) {
    const timeout = 5000

    return Promise.race([
      navigator.mediaDevices.getUserMedia(constraints),
      new Promise((_, reject) => setTimeout(() => reject(new Error("getUserMedia timeout")), timeout)),
    ])
  }

  // Obtain the video stream and send it to the video element
  async function startCamera(constraints, maxRetries = 3) {
    let lastError = null

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        console.log(`Попытка #${attempt} открыть камеру ${constraints.video.deviceId}`)

        // Pause between attempts, because Android may release the camera slowly
        await new Promise((r) => setTimeout(r, 1000))
        stream = await getUserMediaWithTimeout(constraints)
        await startVideo(constraints.video.deviceId)
        return
      } catch (error) {
        lastError = error
        console.log(`❌ Ошибка камеры на попытке ${attempt}:`, error)
      }
    }

    throw lastError
  }

  try {
    if (stream) {
      stopStream()
    }
    await startCamera(constraints)
  } catch (error) {
    switch (error.name) {
      case "OverconstrainedError":
        systemError = `❌ Требуемое разрешение ${constraints.video.width.ideal}x${constraints.video.height.ideal}px не поддерживается вашим устройством.`
        logStatus()
        break
      case "NotAllowedError":
        systemError = "❌ Доступ к камере не разрешён."
        logStatus()
        break
      default:
        systemError = `❌ ${error.message}`
        logStatus()
    }

    scanButton.hide()
  }
}

// Start streaming the camera feed to the video element on the page
async function startVideo(deviceId) {
  videoEl.srcObject = stream
  await videoEl.play()
  activeCameraId = deviceId
  console.log(`✅ Камера ${activeCameraId} запущена.`)
  systemError = null
  logStatus()

  const { videoWidth, videoHeight } = videoEl
  // duplicate canvas size for overlay
  canvasEl.width = canvasOverlayEl.width = videoWidth
  canvasEl.height = canvasOverlayEl.height = videoHeight
  // we use opacity for css animation
  canvasEl.style.opacity = "1"

  const ctx = canvasEl.getContext("2d", { willReadFrequently: true })

  const animate = function () {
    ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height)
    requestAnimationFrame(animate)
  }
  animate()
}

// Capture a frame from the camera
function requestFrame() {
  // Вывод изображений в консоль и в debug-блок на странице
  if (debug) {
    console.info(
      "%c ",
      `line-height:8rem;padding-right:25%;background:url(${canvasEl.toDataURL("image/jpeg", 1.0)}) top left / contain no-repeat`,
    )

    const logImageBlock = document.querySelector("#debug-image-log")
    const img = document.createElement("img")
    img.src = canvasEl.toDataURL("image/jpeg", 1.0)
    img.style.marginBottom = "12px"
    logImageBlock.appendChild(img)
  }

  return {
    requestType: "frame",
    imageData: canvasEl
      .getContext("2d", { willReadFrequently: true })
      .getImageData(0, 0, canvasEl.width, canvasEl.height),
  }
}

// Draw a frame around the recognized object
const drawQuadrangle = (p) => {
  const path = new Path2D()
  path.moveTo(p[0].x, p[0].y)
  path.lineTo(p[1].x, p[1].y)
  path.lineTo(p[2].x, p[2].y)
  path.lineTo(p[3].x, p[3].y)
  path.lineTo(p[0].x, p[0].y)
  return path
}

const canvasHandler = {
  // Clear the overlay
  clear(overlayCanvas: HTMLCanvasElement) {
    overlayCanvas.getContext("2d").clearRect(0, 0, overlayCanvas.width, overlayCanvas.height)
  },

  // Draw an overlay with frames on top of the video
  draw(result, overlayCanvas: HTMLCanvasElement) {
    this.clear(overlayCanvas)
    const ctx = overlayCanvas.getContext("2d")

    if (result?.codeObjectQuadrangles) {
      for (let i = 0; i < result.codeObjectQuadrangles.length; i++) {
        const p = result.codeObjectQuadrangles[i]
        ctx.lineWidth = 4
        ctx.strokeStyle = "green"
        ctx.stroke(drawQuadrangle(p))
      }
    }
  },
}

function translatePropName(name) {
  const propNames = {
    number: "Номер",
    name: "Имя",
    expiry_date: "Срок действия",
    secret_code: "Код проверки подлинности",
    bytes: "Данные",
    value: "Значение",
  }
  return propNames[name] || name
}

// Вывести результат сканирования на страницу
function printResult(data: Record<string, any>): void {
  systemError = null
  logStatus()

  const resultWrapperEl = document.querySelector("#result-wrapper") as HTMLElement
  resultWrapperEl.style.display = "block"

  const output = document.querySelector("#output") as HTMLElement
  const outputFieldTemplate = document.querySelector("#output-field-template") as HTMLTemplateElement
  const outputAttrTemplate = document.querySelector("#output-attr-template") as HTMLTemplateElement

  // reset output element
  output.innerHTML = ""

  // field iterator
  for (const prop in data) {
    if (prop === "type") continue

    // skip empty attributes
    if (prop === "attributes" && Object.entries(data[prop]).length === 0) continue

    if (prop === "attributes") {
      const attributesEl = outputAttrTemplate.content.cloneNode(true) as DocumentFragment
      const ul = attributesEl.querySelector("ul") as HTMLUListElement

      for (const attr in data[prop]) {
        const li = document.createElement("li")
        li.innerText = `${attr}: ${data[prop][attr]}`
        ul.appendChild(li)
      }

      output.appendChild(attributesEl)
      continue
    }

    const propertyEl = outputFieldTemplate.content.cloneNode(true) as DocumentFragment

    const b = propertyEl.querySelector("b") as HTMLElement
    const spanBinary = propertyEl.querySelector("b+span") as HTMLElement
    const spanString = propertyEl.querySelector("b+span+span") as HTMLElement

    b.innerText = `${translatePropName(prop)}:`
    spanBinary.innerText = data[prop].value_binary
    spanString.innerText = data[prop].value_string

    output.appendChild(propertyEl)
  }
}

function scrollToResult(): void {
  const resultWrapper = document.querySelector("#result-wrapper") as HTMLElement
  window.scrollTo({
    top: resultWrapper.offsetTop,
    behavior: "smooth",
  })
}

/* debug */
if (debug) {
  const logBlock = document.querySelector("#debug-log")

  // Переопределение console.log чтобы он писался в debug-блок на странице
  const consoleLog = console.log
  console.log = function (...args) {
    consoleLog.apply(console, args)
    const message = args.map((a) => (typeof a === "object" ? JSON.stringify(a, null, 2) : String(a))).join(" ")
    logBlock.textContent += `${message}\n`
  }

  // Переопределение console.error чтобы он писался в debug-блок на странице
  const consoleError = console.error
  console.error = function (...args) {
    consoleError.apply(console, args)
    const message = args.map((a) => (typeof a === "object" ? JSON.stringify(a, null, 2) : String(a))).join(" ")
    logBlock.textContent += `${message}\n`
  }
}

// Application version, used to ensure the app is loaded not from cache
document.querySelector("#version").textContent = `v1.3.0 ${debug ? "debug" : ""}`

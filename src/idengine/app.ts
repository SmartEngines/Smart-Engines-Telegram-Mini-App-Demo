/**
 Copyright (c) 2016-2025, Smart Engines Service LLC
 All rights reserved.
 */

import propsTranslations from "./props/props-translation"
import { passportImages, passportProps } from "./props/passport"
import { registrationImages, registrationProps } from "./props/registration"

const cameraSelectEl: HTMLSelectElement = document.querySelector("#camera-select")
const videoEl: HTMLVideoElement = document.querySelector("#video")
const canvasEl: HTMLCanvasElement = document.querySelector("#canvas")
const canvasOverlayEl: HTMLCanvasElement = document.querySelector("#canvas-overlay")
const scanButtonEl: HTMLElement = document.querySelector("#scan-button")
const curtainEl: HTMLElement = document.querySelector("#curtain")
const loaderEl: HTMLElement = document.querySelector("#loader")
const resultWrapperEl: HTMLElement = document.querySelector("#result-wrapper")
const logEl: HTMLElement = document.querySelector("#wasm-log")
const scanFaceButtonEl: HTMLElement = document.querySelector("#capture-face-button")
const faceSimilarityWrapperEl: HTMLElement = document.querySelector("#face-check-wrapper")
const faceResultEl: HTMLElement = document.querySelector("#face-result")

let photoFromResult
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
  const activeCamera = cameras.find((camera) => camera.deviceId === activeCameraId)
  if (activeCamera && activeCamera.facingMode.includes("user")) {
    await switchToCameraByType("rear")
  }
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
  } catch (error) {
    loader.hide()
    if (error.message === "Play error") {
      systemError = "❌ Воспроизведение видео заблокировано браузером."
      logStatus()
      return
    }

    switch (error.name) {
      case "NotAllowedError":
        systemError = "❌ Требуется разрешить доступ к камере."
        logStatus()
        return

      default:
        systemError = `❌ ${error}`
        logStatus()
        return
    }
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
        console.log('message.data')
        console.log(message.data)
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
        printResult(result)
        scrollToElement(resultWrapperEl)
        // Clear overlay canvas
        canvasHandler.clear(canvasOverlayEl)
        // reset session on result. Overwise you will always get result of latest document every request.
        SEWorker.postMessage({ requestType: "reset" })
        break

      // processing face check result
      case "faceResult":
        let faceResult = message.data
        status = `👍 Лица сверены за ${faceResult.time} сек.`
        logStatus()
        faceResultEl.innerHTML = `Схожесть: ${Math.round(faceResult.similarity_estimation * 100)}%`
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
    passport: "default:rus.passport.national",
    registration: "default:rus.passport.registration",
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

  try {
    await Promise.race([
      videoEl.play(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Play timeout")), 5000)),
    ])
  } catch (error) {
    throw error.message
  }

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

    if (result?.templateDetection) {
      for (let i = 0; i < result.templateDetection.length; i++) {
        const p = result.templateDetection[i]
        ctx.lineWidth = 4
        ctx.strokeStyle = "red"
        ctx.stroke(drawQuadrangle(p))
      }
    }

    if (result?.templateSegmentation) {
      for (let i = 0; i < result.templateSegmentation.length; i++) {
        const p = result.templateSegmentation[i]
        ctx.lineWidth = 4
        ctx.strokeStyle = "green"
        ctx.stroke(drawQuadrangle(p))
      }
    }
  },
}

/* Working with scan results */

// Arrange the fields in the scan result in the specified order
function order(result) {
  let propsOrder = []
  let imagesOrder = []
  if (result.docType === "rus.passport.national") {
    propsOrder = passportProps
    imagesOrder = passportImages
  }
  if (result.docType === "rus.passport.registration") {
    propsOrder = registrationProps
    imagesOrder = registrationImages
  }
  const sortedProps = Object.entries(result.data).sort((a, b) => {
    return propsOrder.indexOf(a[0]) - propsOrder.indexOf(b[0])
  })
  const sortedImages = Object.entries(result.images).sort((a, b) => {
    return imagesOrder.indexOf(a[0]) - imagesOrder.indexOf(b[0])
  })
  return {
    ...result,
    data: sortedProps.map((item) => [item[0], item[1].value]),
    images: sortedImages,
  }
}

// Filter the document fields before displaying
function filterResult(result) {
  let filteredProps = []
  let filteredImages = []
  console.log('')
  console.log()
  if (result.docType === "rus.passport.national") {
    filteredProps = passportProps
    filteredImages = passportImages
  }
  if (result.docType === "rus.passport.registration") {
    filteredProps = registrationProps
    filteredImages = registrationImages
  }
  return {
    ...result,
    data: result.data.filter((item) => filteredProps.includes(item[0])),
    images: result.images.filter((item) => filteredImages.includes(item[0])),
  }
}

// Translate the scan result fields
function translatePropName(name) {
  const propNames = propsTranslations
  return propNames[name] || name
}

// Display the scan result on the page
function printResult(result) {
  systemError = null
  logStatus()

  resultWrapperEl.style.display = "block"
  faceSimilarityWrapperEl.style.display = "block"
  const output = document.querySelector("#output")
  const outputFieldTemplate: HTMLTemplateElement = document.querySelector("#output-field-template")
  const outputImageTemplate: HTMLTemplateElement = document.querySelector("#output-image-template")

  // reset output element
  output.innerHTML = ""

  const orderedResult = order(result)
  console.log('orderedResult')
  console.log(orderedResult)
  const filteredResult = filterResult(orderedResult)
  console.log('filteredResult')
  console.log(filteredResult)

  // field iterator
  for (const prop of filteredResult.data) {
    const outputField = outputFieldTemplate.content.cloneNode(true) as DocumentFragment
    outputField.querySelector("b").innerText = `${translatePropName(prop[0])}:`
    outputField.querySelector("span").innerText = prop[1]
    output.appendChild(outputField)
  }

  // add separator
  output.appendChild(document.createElement("hr"))

  // image iterator
  for (const image of filteredResult.images) {
    if (image[0] === "photo") {
      photoFromResult = image[1]
    }

    const outputImage = outputImageTemplate.content.cloneNode(true) as DocumentFragment
    outputImage.querySelector("b").innerText = translatePropName(image[0])
    outputImage.querySelector("img").src = image[1]
    outputImage.querySelector("img").className = image[0]
    output.appendChild(outputImage)
  }
}

function scrollToElement(element) {
  window.scrollTo({
    top: element.offsetTop - 75,
    behavior: "smooth",
  })
}

/* Face verification */

// Click on the face capture button for verification
scanFaceButtonEl.addEventListener("click", async () => {
  curtain.hide()
  scanButton.hide()
  await startFaceSimilarityCheckWithCamera()
})

// Start face verification between the document and the captured photo
async function startFaceSimilarityCheckWithCamera() {
  systemError = null
  logStatus()

  const pageTop = document.querySelector("#page-top")

  if (!photoFromResult) {
    systemError = "❌ Фотография на документе не найдена"
    curtain.show()
    scanButton.show()
    logStatus()
    return
  }

  try {
    await switchToCameraByType("front")
  } catch {
    return
  }

  scrollToElement(pageTop)
  await startCountdown()
  let photoFromCamera = requestFrame()
  const readerPhotoFromCamera = new FileReader()
  readerPhotoFromCamera.addEventListener("load", () => {
    proceedFaceB()
  })
  const photoFromCameraBlob = await getBlobFromImageData(photoFromCamera.imageData)
  readerPhotoFromCamera.readAsArrayBuffer(photoFromCameraBlob)

  async function proceedFaceB() {
    const readerPhotoFromDocument = new FileReader()
    let blob = await fetch(photoFromResult).then((r) => r.blob())
    readerPhotoFromDocument.readAsArrayBuffer(blob)

    readerPhotoFromDocument.addEventListener("load", () => {
      SEWorker.postMessage({
        requestType: "face",
        faceData: {
          faceA: readerPhotoFromCamera.result,
          faceB: readerPhotoFromDocument.result,
        },
      })

      curtain.show()
      scanButton.show()
      const facesResultEl: HTMLElement = document.querySelector("#faces-result")
      facesResultEl.style.display = "block"
      const documentPhotoEl: HTMLImageElement = document.querySelector("#document-photo")
      const cameraPhotoEl: HTMLImageElement = document.querySelector("#camera-photo")
      documentPhotoEl.src = photoFromResult
      cameraPhotoEl.src = URL.createObjectURL(photoFromCameraBlob)
      scrollToElement(facesResultEl)
    })
  }
}

// Convert ImageData to a Blob
function getBlobFromImageData(imageData: ImageData): Promise<Blob> {
  let width = imageData.width
  let height = imageData.height
  let canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  let ctx = canvas.getContext("2d")
  ctx.putImageData(imageData, 0, 0) // synchronous

  return new Promise((resolve) => {
    canvas.toBlob(resolve) // implied image/png format
  })
}

// Start the countdown before taking a photo for face verification
function startCountdown() {
  return new Promise<void>((resolve) => {
    const text: HTMLElement = document.querySelector("#countdown-text")
    const number: HTMLElement = document.querySelector("#countdown-number")
    const label: HTMLElement = document.querySelector("#get-ready-label")

    text.style.display = "block"
    number.style.display = "block"
    number.textContent = "3"
    label.textContent = "Смотрите в камеру..."

    const countdown = [3, 2, 1]
    let i = 0

    const interval = setInterval(() => {
      number.textContent = String(countdown[i])
      i++

      if (i >= countdown.length) {
        clearInterval(interval)

        setTimeout(() => {
          text.style.display = "none"
          label.textContent = ""
          number.textContent = ""
          resolve()
        }, 1000)
      }
    }, 1000)
  })
}

/* debug */

document.querySelector("#front-camera-select").addEventListener("click", async () => {
  await switchToCameraByType("front")
})

document.querySelector("#rear-camera-select").addEventListener("click", async () => {
  await switchToCameraByType("rear")
})

if (debug) {
  const logBlock = document.querySelector("#debug-log")

  // Override console.log to write output to the debug block on the page
  const consoleLog = console.log
  console.log = function (...args) {
    consoleLog.apply(console, args)
    const message = args.map((a) => (typeof a === "object" ? JSON.stringify(a, null, 2) : String(a))).join(" ")
    logBlock.textContent += `${message}\n`
  }
}

document.querySelector("#document-photo").addEventListener("click", async function () {
  await handleDocumentPhotoClick(this)
})

document.querySelector("#camera-photo").addEventListener("click", async function () {
  await handleCameraPhotoClick(this)
})

async function handleDocumentPhotoClick(photoEl) {
  const blobJpeg = await blobUrlToBlob(photoEl.src)
  const blob = await jpegBlobToPngBlob(blobJpeg)
  const dataUrl = await blobToDataUrl(blob)
  await copyToClipboard(dataUrl)
}

async function handleCameraPhotoClick(photoEl) {
  const blob = await blobUrlToBlob(photoEl.src)
  const dataUrl = await blobToDataUrl(blob)
  await copyToClipboard(dataUrl)
}

async function blobUrlToBlob(blobUrl) {
  const response = await fetch(blobUrl)
  return await response.blob()
}

async function jpegBlobToPngBlob(jpegBlob) {
  const img: HTMLImageElement = await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(jpegBlob)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = reject
    image.src = url
  })

  const canvas = document.createElement("canvas")
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext("2d")
  ctx.drawImage(img, 0, 0)

  return await new Promise((resolve) => {
    canvas.toBlob(resolve, "image/png")
  })
}

async function blobToDataUrl(blob) {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

// Copy the Base64 photo to the clipboard
async function copyToClipboard(dataUrl) {
  const copyResult = document.querySelector("#copy-result")

  try {
    await navigator.clipboard.writeText(dataUrl)
    console.log("Ссылка скопирована в буфер обмена")

    copyResult.textContent = "Ссылка скопирована в буфер обмена"
    setTimeout(() => {
      copyResult.textContent = ""
    }, 3000)
  } catch {
    const linkWrapper: HTMLElement = document.querySelector("#link-wrapper")
    linkWrapper.style.display = "block"

    const link: HTMLInputElement = document.querySelector("#link")
    link.value = dataUrl
    link.focus()
    link.select()

    try {
      const successful = document.execCommand("copy")

      if (successful) {
        copyResult.textContent = "Ссылка скопирована в буфер обмена"
      } else {
        copyResult.textContent = "Скопируйте ссылку внизу экрана"
        link.style.height = "1px"
        link.style.height = 25 + link.scrollHeight + "px"
        link.select()
      }

      setTimeout(() => {
        copyResult.textContent = ""
      }, 3000)
    } catch (error) {
      console.log("Link copy error:", error)
    }

    linkWrapper.style.display = "none"
  }
}

// Application version, used to ensure the app is loaded not from cache
document.querySelector("#version").textContent = `v1.3.0 ${debug ? "debug" : ""}`

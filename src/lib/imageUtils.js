/**
 * Client-side image compression and resizing utilities.
 * Prevents multi-megabyte raw base64 blobs from bloating database rows
 * and causing statement timeouts on catalog queries.
 */

export const isHugeDataUrl = (val, maxChars = 180000) => {
  return typeof val === 'string' && val.startsWith('data:image/') && val.length > maxChars
}

/**
 * Resize and compress a data:image/* Data URL using an offscreen canvas.
 */
export const compressImageDataUrl = (dataUrl, { maxSize = 900, quality = 0.78 } = {}) => {
  return new Promise((resolve) => {
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      resolve(dataUrl)
      return
    }

    const img = new Image()
    img.onload = () => {
      try {
        let { width, height } = img
        if (width > maxSize || height > maxSize) {
          if (width >= height) {
            height = Math.round((height * maxSize) / width)
            width = maxSize
          } else {
            width = Math.round((width * maxSize) / height)
            height = maxSize
          }
        }

        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, width)
        canvas.height = Math.max(1, height)
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(dataUrl)
          return
        }

        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

        // Prefer WebP for best compression; fallback to JPEG
        let compressed = canvas.toDataURL('image/webp', quality)
        if (!compressed.startsWith('data:image/webp')) {
          compressed = canvas.toDataURL('image/jpeg', quality)
        }

        resolve(compressed.length < dataUrl.length ? compressed : dataUrl)
      } catch {
        resolve(dataUrl)
      }
    }
    img.onerror = () => resolve(dataUrl)
    img.src = dataUrl
  })
}

/**
 * Read a browser File object and return a compressed data URL.
 */
export const compressImageFile = (file, options = { maxSize: 900, quality: 0.78 }) => {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No file provided'))
      return
    }
    const reader = new FileReader()
    reader.onload = async (e) => {
      const rawDataUrl = e.target?.result
      const compressed = await compressImageDataUrl(rawDataUrl, options)
      resolve(compressed)
    }
    reader.onerror = () => reject(new Error('Failed to read image file'))
    reader.readAsDataURL(file)
  })
}

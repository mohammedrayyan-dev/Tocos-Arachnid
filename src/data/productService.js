import { supabase } from "../lib/supabase"
import { filterActiveProducts } from "../lib/deletionSync"
import beginnerTarantula from "../assets/image/beginner-tarantula-care.webp"
import mexicanRedKnee from "../assets/image/mexican-red-knee.webp"
import brazilianBlack from "../assets/image/brazilian-black.webp"
import bioactiveMasterclass from "../assets/image/bioactive-masterclass.webp"
import isopodsCare from "../assets/image/isopods-care.webp"
import millipedeCare from "../assets/image/millipede-care.webp"
import heroImage from "../assets/image/hero-image.webp"

const FULL_PRODUCT_CATALOG = []

const resolveProductImage = (product) => {
  const thumb = product.thumbnail || product.image
  if (thumb && typeof thumb === 'string' && thumb.trim() !== '' && !thumb.includes('placehold.co')) {
    return thumb
  }
  const images = Array.isArray(product.images) ? product.images : []
  const candidate = images.find(url => url && typeof url === 'string' && url.trim() !== '' && !url.includes('placehold.co'))
  if (candidate) return candidate

  if (thumb && typeof thumb === 'string' && thumb.trim() !== '') {
    return thumb
  }

  const name = String(product.name || '').toLowerCase()
  const cat = String(product.category || '').toLowerCase()
  const sub = String(product.sub_category || '').toLowerCase()

  if (name.includes('mexican') || name.includes('hamorii') || name.includes('red knee')) return mexicanRedKnee
  if (name.includes('brazilian') || name.includes('pulchra') || name.includes('black')) return brazilianBlack
  if (cat.includes('tarantula') || sub.includes('arboreal') || sub.includes('terrestrial') || sub.includes('new world') || sub.includes('old world')) return beginnerTarantula
  if (cat.includes('enclosure') || sub.includes('acrylic') || sub.includes('glass')) return bioactiveMasterclass
  if (cat.includes('feed') || name.includes('roach') || name.includes('worm') || name.includes('fly')) return isopodsCare
  if (cat.includes('amphibian') || cat.includes('reptile') || name.includes('frog') || name.includes('snake') || name.includes('gecko')) return millipedeCare

  return heroImage
}

const categorizeProduct = (p) => {
    const name = String(p.name || '').toLowerCase()
    const sub = String(p.sub_category || '').toLowerCase()
    const cat = String(p.category || '').toLowerCase()

    let category = p.category || 'Tarantulas'
    let sub_category = p.sub_category || 'Terrestrial'
    let origin_tag = p.origin_tag || (sub.includes('old') || name.includes('metallica') ? 'OLD WORLD' : 'NEW WORLD')
    let care_level = p.care_level || (name.includes('beginner') || name.includes('hamorii') ? 'Best for Beginners' : 'Best for Collectors')
    let temperament = p.temperament || (name.includes('defensive') || name.includes('metallica') ? 'Defensive' : 'Docile')
    let residence = p.residence || (sub.includes('arboreal') || name.includes('tree') || name.includes('metallica') ? 'Arboreal' : 'Terrestrial')

    return {
        ...p,
        category,
        sub_category,
        origin_tag,
        care_level,
        temperament,
        residence,
        description: p.description || '',
        variants: p.variants || null
    }
}

// Extract variants from native column or description metadata fallback
export const getProductVariants = (product) => {
    if (product?.variants?.options && Array.isArray(product.variants.options) && product.variants.options.length > 0) {
        return product.variants
    }
    if (typeof product?.description === 'string' && product.description.includes('<!--SIZES:')) {
        try {
            const match = product.description.match(/<!--SIZES:([\s\S]*?)-->/)
            if (match && match[1]) {
                return JSON.parse(match[1])
            }
        } catch (e) {
            console.warn("Failed to parse embedded sizes metadata:", e)
        }
    }
    return null
}

// Strip internal metadata comments for display
export const getCleanDescription = (desc) => {
    if (!desc) return ""
    return desc
        .replace(/<!--SIZES:[\s\S]*?-->/g, '')
        .replace(/<!--IMAGES:[\s\S]*?-->/g, '')
        .trim()
}

// Extract gallery images (max 4) from images column, embedded metadata, or fallback single image
export const getProductGalleryImages = (product) => {
    if (!product) return []

    let images = []

    // 1. Check native images column
    if (product.images) {
        if (Array.isArray(product.images)) {
            images = product.images.filter(img => typeof img === 'string' && img.trim() !== '')
        } else if (typeof product.images === 'string') {
            try {
                const parsed = JSON.parse(product.images)
                if (Array.isArray(parsed)) {
                    images = parsed.filter(img => typeof img === 'string' && img.trim() !== '')
                }
            } catch (e) {
                if (product.images.includes(',')) {
                    images = product.images.split(',').map(s => s.trim()).filter(Boolean)
                } else if (product.images.trim()) {
                    images = [product.images.trim()]
                }
            }
        }
    }

    // 2. Fallback to embedded <!--IMAGES:[...]--> metadata in description
    if (images.length === 0 && typeof product.description === 'string' && product.description.includes('<!--IMAGES:')) {
        try {
            const match = product.description.match(/<!--IMAGES:([\s\S]*?)-->/)
            if (match && match[1]) {
                const parsed = JSON.parse(match[1])
                if (Array.isArray(parsed)) {
                    images = parsed.filter(img => typeof img === 'string' && img.trim() !== '')
                }
            }
        } catch (e) {
            console.warn("Failed to parse embedded images metadata:", e)
        }
    }

    // 3. Fallback to single image / thumbnail / resolveProductImage
    if (images.length === 0) {
        const single = product.thumbnail || product.image || resolveProductImage(product)
        if (single) images = [single]
    }

    // Return max 4 valid images
    return images.slice(0, 4)
}

// Resolve custom sizes with their specific pricing
export const getSizeOptionsWithPrices = (product) => {
    const basePrice = typeof product?.price === 'number' 
        ? product.price 
        : (parseFloat(String(product?.price || 0).replace(/[^\d.]/g, '')) || 0)
    
    const variants = getProductVariants(product)

    if (variants?.options && Array.isArray(variants.options) && variants.options.length > 0) {
        const unitStr = variants.unit ? ` ${variants.unit}` : ""
        return variants.options.map((opt, idx) => {
            const optPrice = typeof opt.price === 'number' 
                ? opt.price 
                : (parseFloat(String(opt.price || '').replace(/[^\d.]/g, '')) || basePrice)
            return {
                id: opt.id || `sz-${idx}`,
                label: `${opt.value || opt.size || ''}${unitStr}`.trim(),
                price: optPrice
            }
        })
    }

    // Default sizes based on category
    const cat = (product?.category || "").toLowerCase()
    const subCat = (product?.sub_category || "").toLowerCase()

    let defaultLabels = ["0 - 1 cm (Sling)", "1 - 2 cm (Juvenile)", "2 - 4 cm (Sub-Adult)", "4 - 6 cm (Adult)"]

    if (cat.includes("enclosure") || subCat.includes("enclosure") || subCat.includes("vivarium")) {
        defaultLabels = ["Small (20x20x30 cm)", "Medium (30x30x45 cm)", "Large (45x45x60 cm)", "XL (60x45x90 cm)"]
    } else if (cat.includes("bioactive") || cat.includes("substrate") || subCat.includes("substrate") || subCat.includes("decor")) {
        defaultLabels = ["1 Litre", "2 Litres", "5 Litres", "10 Litres"]
    } else if (cat.includes("reptile") || subCat.includes("reptile") || subCat.includes("lizard") || subCat.includes("snake") || subCat.includes("frog")) {
        defaultLabels = ["Baby / Hatchling", "Juvenile", "Sub-Adult", "Adult"]
    }

    return defaultLabels.map((lbl, idx) => ({
        id: `def-${idx}`,
        label: lbl,
        price: basePrice
    }))
}

// Safe no-op backward compatibility helper - never filters out real database items
export const isDummyProduct = () => false

// Clean any stale local products cache
try {
    if (typeof window !== 'undefined') {
        localStorage.removeItem('tocos_client_products')
        localStorage.removeItem('tocos_local_products')
    }
} catch (e) {}

// Lightweight metadata columns (excludes large image/description blobs to prevent DB statement timeouts)
const PRODUCT_META_COLUMNS = "id,slug,name,price,in_stock,scientific_name,created_at,discounted_price,residence,featured,temperament,species,care_level,variants,category,sub_category,common_name,stock,is_low_stock,is_featured,is_hidden,is_archived,featured_type,origin_tag,ref_number"
const thumbnailCache = new Map()
let bulkThumbnailsTimedOut = false

const getRestBaseUrl = () => {
    return (import.meta.env.DEV && typeof window !== 'undefined')
        ? `${window.location.origin}/supabase-rest`
        : import.meta.env.VITE_SUPABASE_URL
}

const getRestHeaders = () => ({
    apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
    Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`
})

export const primeProductCache = (product) => {
    if (!product?.id) return
    const thumb = product.thumbnail || product.image || (Array.isArray(product.images) && product.images[0])
    if (thumb && typeof thumb === 'string' && thumb.trim() !== '') {
        thumbnailCache.set(String(product.id), thumb)
    }
}

const formatProductRow = (p) => {
    const resolvedImg = resolveProductImage(p)
    const priceNum = Number(p.price) || 0
    const formatted = {
        ...p,
        price: priceNum,
        thumbnail: resolvedImg,
        image: resolvedImg,
        in_stock: p.in_stock !== false && (p.stock === undefined || p.stock === null || Number(p.stock) > 0)
    }
    return categorizeProduct(formatted)
}

const fetchWithTimeout = async (url, options = {}, timeoutMs = 3500) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
        return await fetch(url, { ...options, signal: controller.signal, cache: 'no-store' })
    } finally {
        clearTimeout(timer)
    }
}

const hydrateThumbnails = async (rows) => {
    if (!Array.isArray(rows) || rows.length === 0) return rows
    const missingIds = rows.map(r => String(r.id)).filter(id => !thumbnailCache.has(id))

    if (missingIds.length > 0) {
        const baseUrl = getRestBaseUrl()
        const headers = getRestHeaders()

        // Try fast single bulk query first unless previously detected slow/bloated
        if (!bulkThumbnailsTimedOut) {
            try {
                const res = await fetchWithTimeout(`${baseUrl}/rest/v1/products?select=id,thumbnail`, { headers }, 3000)
                if (res.ok) {
                    const thumbRows = await res.json()
                    if (Array.isArray(thumbRows)) {
                        thumbRows.forEach(tr => {
                            if (tr?.id && tr.thumbnail) {
                                thumbnailCache.set(String(tr.id), tr.thumbnail)
                            }
                        })
                    }
                } else {
                    bulkThumbnailsTimedOut = true
                }
            } catch {
                bulkThumbnailsTimedOut = true
            }
        }

        // If bulk timed out (e.g. legacy multi-MB rows in table), fetch missing thumbnails individually with safe timeout
        const stillMissing = rows.map(r => String(r.id)).filter(id => !thumbnailCache.has(id))
        if (stillMissing.length > 0 && bulkThumbnailsTimedOut) {
            await Promise.allSettled(
                stillMissing.map(async (id) => {
                    try {
                        const res = await fetchWithTimeout(
                            `${baseUrl}/rest/v1/products?id=eq.${encodeURIComponent(id)}&select=id,thumbnail`,
                            { headers },
                            2500
                        )
                        if (res.ok) {
                            const data = await res.json()
                            if (Array.isArray(data) && data[0]?.thumbnail) {
                                thumbnailCache.set(id, data[0].thumbnail)
                            }
                        }
                    } catch {
                        // Individual oversized row timed out — resolveProductImage fallback will handle it
                    }
                })
            )
        }
    }

    return rows.map(r => {
        const cached = thumbnailCache.get(String(r.id))
        return cached ? { ...r, thumbnail: cached, image: r.image || cached } : r
    })
}

export const fetchSafeProductsList = async ({ includeThumbnails = true } = {}) => {
    let rawRows = null

    try {
        const { data, error } = await supabase
            .from("products")
            .select(PRODUCT_META_COLUMNS)
            .order("created_at", { ascending: false })

        if (!error && Array.isArray(data)) {
            rawRows = data
        } else if (error) {
            // Fallback to core columns if any optional column doesn't exist
            const core = await supabase
                .from("products")
                .select("id,slug,name,price,category,sub_category,origin_tag,common_name,stock,is_hidden,is_archived,is_featured,created_at")
                .order("created_at", { ascending: false })
            if (!core.error && Array.isArray(core.data)) {
                rawRows = core.data
            }
        }
    } catch (e) {
        console.warn("Supabase metadata fetch notice, trying REST fallback:", e)
    }

    if (rawRows === null) {
        try {
            const res = await fetchWithTimeout(
                `${getRestBaseUrl()}/rest/v1/products?select=${PRODUCT_META_COLUMNS}&order=created_at.desc`,
                { headers: getRestHeaders() },
                5000
            )
            if (res.ok) {
                const json = await res.json()
                if (Array.isArray(json)) rawRows = json
            }
        } catch (err) {
            console.error("Direct metadata REST fetch error:", err)
        }
    }

    if (!Array.isArray(rawRows)) return null

    const activeData = filterActiveProducts(rawRows)
    return includeThumbnails ? await hydrateThumbnails(activeData) : activeData
}

export const getAllProducts = async (retries = 1) => {
    const safeRows = await fetchSafeProductsList({ includeThumbnails: true })
    if (Array.isArray(safeRows)) {
        return safeRows.map(formatProductRow)
    }

    if (retries > 0) {
        await new Promise(r => setTimeout(r, 300))
        return getAllProducts(retries - 1)
    }

    return []
}

export const getProductBySlug = async (slug) => {
    if (!slug) return null
    const cleanSlug = String(slug).trim()
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanSlug)

    // 1. Direct single-product query by slug (avoids downloading entire catalog)
    try {
        let query = supabase.from("products").select("*")
        query = isUuid ? query.or(`slug.ilike.${cleanSlug},id.eq.${cleanSlug}`) : query.ilike("slug", cleanSlug)
        const { data, error } = await query.limit(1)
        if (!error && Array.isArray(data) && data[0]) {
            const active = filterActiveProducts([data[0]])
            if (active.length > 0) {
                primeProductCache(active[0])
                return formatProductRow(active[0])
            }
            return null
        }
    } catch (e) {
        console.warn("Single product query notice, trying REST fallback:", e)
    }

    // 2. Direct REST fallback for single product
    try {
        const filterParam = isUuid
            ? `or=(slug.ilike.${encodeURIComponent(cleanSlug)},id.eq.${encodeURIComponent(cleanSlug)})`
            : `slug=ilike.${encodeURIComponent(cleanSlug)}`
        const res = await fetchWithTimeout(
            `${getRestBaseUrl()}/rest/v1/products?${filterParam}&select=*&limit=1`,
            { headers: getRestHeaders() },
            6000
        )
        if (res.ok) {
            const data = await res.json()
            if (Array.isArray(data) && data[0]) {
                const active = filterActiveProducts([data[0]])
                if (active.length > 0) {
                    primeProductCache(active[0])
                    return formatProductRow(active[0])
                }
                return null
            }
        }
    } catch (e) {
        console.warn("Single product REST fallback notice:", e)
    }

    // 3. Final fallback across full list
    const all = await getAllProducts()
    const lower = cleanSlug.toLowerCase()
    return all.find(p => p.slug?.toLowerCase() === lower || String(p.id) === lower) || null
}

export const getProductsByCategory = async (category) => {
    const all = await getAllProducts()
    if (!category || category === "Shop All" || category === "All Products" || category === "All" || category.toLowerCase().includes("shop-all")) return all
    const search = String(category).toLowerCase().replace(/-/g, " ").trim()

    const matched = all.filter(p => {
        const cat = String(p.category || "").toLowerCase()
        const sub = String(p.sub_category || "").toLowerCase()
        const name = String(p.name || "").toLowerCase()
        const desc = String(p.description || "").toLowerCase()

        if (search.includes("tarantula")) {
            return cat.includes("tarantula") || sub.includes("world") || sub.includes("terrestrial") || sub.includes("arboreal") || !cat || cat === "no_category"
        }
        if (search.includes("enclosure") || search.includes("terrarium")) {
            return cat.includes("enclosure") || sub.includes("enclosure") || name.includes("enclosure") || name.includes("terrarium") || name.includes("crib")
        }
        if (search.includes("feed") || search.includes("feeder")) {
            return cat.includes("feed") || sub.includes("feed") || name.includes("roach") || name.includes("worm") || name.includes("fly")
        }
        if (search.includes("amphibian") || search.includes("frog")) {
            return cat.includes("amphibian") || sub.includes("frog") || name.includes("frog") || name.includes("pacman")
        }
        if (search.includes("reptile") || search.includes("snake") || search.includes("lizard")) {
            return cat.includes("reptile") || sub.includes("snake") || name.includes("snake") || name.includes('gecko')
        }

        return cat.includes(search) || search.includes(cat) || sub.includes(search) || name.includes(search) || desc.includes(search)
    })

    return matched
}

export const getProductsBySubCategory = async (subCategory) => {
    const all = await getAllProducts()
    if (!subCategory || subCategory === "All" || subCategory === "Shop All" || subCategory === "All Products") return all
    const search = String(subCategory).toLowerCase().replace(/-/g, " ").trim()

    const matched = all.filter(p => {
        const sub = String(p.sub_category || "").toLowerCase()
        const origin = String(p.origin_tag || "").toLowerCase()
        const cat = String(p.category || "").toLowerCase()
        const name = String(p.name || "").toLowerCase()
        const desc = String(p.description || "").toLowerCase()
        const residence = String(p.residence || "").toLowerCase()

        if (search === "new world" || search === "old world") {
            return origin.includes(search) || sub.includes(search) || (search === "new world" && !sub.includes("old"))
        }
        if (search === "terrestrial" || search === "arboreal" || search === "fossorial") {
            return residence.includes(search) || sub.includes(search) || (search === "terrestrial" && residence !== "arboreal")
        }

        return (
            sub.includes(search) ||
            origin.includes(search) ||
            search.includes(sub) ||
            search.includes(origin) ||
            cat.includes(search) ||
            name.includes(search) ||
            desc.includes(search)
        )
    })

    return matched
}

export const searchProducts = async (query) => {
    if (!query || query.trim() === "") return []
    const all = await getAllProducts()
    const cleanQuery = query.trim().toLowerCase()
    
    return all.filter(p => 
        p.name?.toLowerCase().includes(cleanQuery) || 
        p.common_name?.toLowerCase().includes(cleanQuery) || 
        p.scientific_name?.toLowerCase().includes(cleanQuery) ||
        p.category?.toLowerCase().includes(cleanQuery) ||
        p.sub_category?.toLowerCase().includes(cleanQuery) ||
        p.origin_tag?.toLowerCase().includes(cleanQuery)
    ).slice(0, 8)
}

export const getFeaturedByType = async (type, limit = 4) => {
    const all = await getAllProducts()
    if (!type) return all.slice(0, limit)
    const search = String(type).toLowerCase()

    const matched = all.filter(p => {
        const feat = String(p.featured || "").toLowerCase()
        const featType = String(p.featured_type || "").toLowerCase()
        const care = String(p.care_level || "").toLowerCase()
        const temp = String(p.temperament || "").toLowerCase()
        return (
            feat.includes(search) ||
            featType.includes(search) ||
            (search.includes("beginner") && (care.includes("beginner") || temp.includes("docile"))) ||
            (search.includes("collector") && (care.includes("collector") || temp.includes("defensive")))
        )
    })

    return matched.slice(0, limit)
}

export const getAllFeaturedByType = async (type) => {
    const all = await getAllProducts()
    if (!type) return all
    const search = String(type).toLowerCase()

    const matched = all.filter(p => {
        const feat = String(p.featured || "").toLowerCase()
        const featType = String(p.featured_type || "").toLowerCase()
        const care = String(p.care_level || "").toLowerCase()
        const temp = String(p.temperament || "").toLowerCase()
        return (
            feat.includes(search) ||
            featType.includes(search) ||
            (search.includes("beginner") && (care.includes("beginner") || temp.includes("docile"))) ||
            (search.includes("collector") && (care.includes("collector") || temp.includes("defensive")))
        )
    })

    return matched
}

export const addProduct = async (product) => {
    const { data, error } = await supabase.from("products").insert(product)
    if (error) throw error
    return data
}

export const updateProduct = async (id, updates) => {
    const { data, error } = await supabase
        .from("products")
        .update(updates)
        .eq("id", id)
    if (error) throw error
    return data
}

export const deleteProduct = async (id) => {
    const { error } = await supabase.from("products").delete().eq("id", id)
    if (error) throw error
}
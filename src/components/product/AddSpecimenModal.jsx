import { useState } from 'react'
import { X, Plus, Trash2, Tag, Layers, Image as ImageIcon, Upload } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { unmarkProductDeleted } from '../../lib/deletionSync'
import { primeProductCache } from '../../data/productService'
import { compressImageFile, compressImageDataUrl, isHugeDataUrl } from '../../lib/imageUtils'
import { toast } from 'sonner'

const DEFAULT_SIZES_BY_CATEGORY = {
  Tarantulas: [
    { id: 1, size: '0 - 1 cm (Sling)', price: '' },
    { id: 2, size: '1 - 2 cm (Juvenile)', price: '' },
    { id: 3, size: '2 - 4 cm (Sub-Adult)', price: '' },
    { id: 4, size: '4 - 6 cm (Adult)', price: '' }
  ],
  Enclosures: [
    { id: 1, size: 'Small (20x20x30 cm)', price: '' },
    { id: 2, size: 'Medium (30x30x45 cm)', price: '' },
    { id: 3, size: 'Large (45x45x60 cm)', price: '' },
    { id: 4, size: 'XL (60x45x90 cm)', price: '' }
  ],
  Bioactive: [
    { id: 1, size: '1 Litre', price: '' },
    { id: 2, size: '2 Litres', price: '' },
    { id: 3, size: '5 Litres', price: '' }
  ],
  Feeders: [
    { id: 1, size: 'Small Pack (25 pcs)', price: '' },
    { id: 2, size: 'Medium Pack (50 pcs)', price: '' },
    { id: 3, size: 'Bulk Pack (100 pcs)', price: '' }
  ]
}

const AddSpecimenModal = ({ isOpen, onClose, onSpecimenAdded }) => {
  const [formData, setFormData] = useState({
    name: '',
    common_name: '',
    category: 'Tarantulas',
    sub_category: 'Terrestrial',
    origin_tag: 'NEW WORLD',
    temperament: 'Docile',
    price: '',
    stock: '10',
    description: '',
    ref_number: `AR-${Math.floor(1000 + Math.random() * 9000)}-A`,
    image: 'https://images.unsplash.com/photo-1589464980073-f3d8e1d8e6ba?w=600&fit=crop'
  })

  const [sizeVariants, setSizeVariants] = useState(DEFAULT_SIZES_BY_CATEGORY['Tarantulas'])
  const [photos, setPhotos] = useState([
    'https://images.unsplash.com/photo-1589464980073-f3d8e1d8e6ba?w=600&fit=crop'
  ])
  const [submitting, setSubmitting] = useState(false)

  const handleAddPhoto = () => {
    if (photos.length >= 4) {
      toast.info('Maximum 4 photos allowed per product')
      return
    }
    setPhotos(prev => [...prev, ''])
  }

  const handlePhotoChange = (index, value) => {
    setPhotos(prev => {
      const updated = [...prev]
      updated[index] = value
      return updated
    })
  }

  const handleRemovePhoto = (index) => {
    if (photos.length === 1) {
      setPhotos([''])
      return
    }
    setPhotos(prev => prev.filter((_, i) => i !== index))
  }

  const handleFileUpload = async (index, file) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file (PNG, JPG, WebP)')
      return
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error('Image size must be under 15MB')
      return
    }
    try {
      const compressed = await compressImageFile(file, { maxSize: 900, quality: 0.78 })
      handlePhotoChange(index, compressed)
    } catch {
      toast.error('Failed to process image file')
    }
  }

  const handleChange = (e) => {
    const { name, value } = e.target
    setFormData(prev => ({ ...prev, [name]: value }))

    // If category changed, update default sizes if user hasn't customized heavily
    if (name === 'category' && DEFAULT_SIZES_BY_CATEGORY[value]) {
      setSizeVariants(DEFAULT_SIZES_BY_CATEGORY[value])
    }
  }

  // Handle custom size input changes
  const handleSizeChange = (id, field, value) => {
    setSizeVariants(prev => prev.map(s => s.id === id ? { ...s, [field]: value } : s))
  }

  const handleAddSizeRow = () => {
    setSizeVariants(prev => [
      ...prev,
      { id: Date.now(), size: '', price: '' }
    ])
  }

  const handleRemoveSizeRow = (id) => {
    setSizeVariants(prev => prev.filter(s => s.id !== id))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!formData.name || !formData.price) {
      toast.error('Scientific Name and Price are required')
      return
    }

    setSubmitting(true)
    try {
      const slug = formData.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Date.now().toString().slice(-4)
      const basePriceNum = parseFloat(formData.price) || 0

      // Filter and format size variants with their specific pricing
      const validSizes = sizeVariants
        .filter(s => s.size && s.size.trim() !== '')
        .map((s, idx) => ({
          id: `sz-${idx}`,
          value: s.size.trim(),
          price: parseFloat(s.price) || basePriceNum
        }))

      const variantsPayload = validSizes.length > 0 ? {
        type: 'size',
        options: validSizes
      } : null

      // Filter and format photos (max 4), auto-compressing any oversized data URLs
      const rawValidPhotos = photos.map(p => (typeof p === 'string' ? p.trim() : '')).filter(Boolean).slice(0, 4)
      const compressedPhotos = await Promise.all(
        rawValidPhotos.map(p => isHugeDataUrl(p) ? compressImageDataUrl(p, { maxSize: 900, quality: 0.78 }) : Promise.resolve(p))
      )
      const primaryPhoto = compressedPhotos[0] || 'https://images.unsplash.com/photo-1589464980073-f3d8e1d8e6ba?w=600&fit=crop'
      const finalPhotosList = compressedPhotos.length > 0 ? compressedPhotos : [primaryPhoto]
      const compactThumb = primaryPhoto.startsWith('data:image/')
        ? await compressImageDataUrl(primaryPhoto, { maxSize: 420, quality: 0.72 })
        : primaryPhoto

      let descWithSizes = formData.description?.trim() || ''
      if (variantsPayload) {
        descWithSizes += `\n\n<!--SIZES:${JSON.stringify(variantsPayload)}-->`
      }
      const descWithImagesFallback = finalPhotosList.length > 0
        ? `${descWithSizes}\n\n<!--IMAGES:${JSON.stringify(finalPhotosList)}-->`
        : descWithSizes

      const parsedStock = parseInt(formData.stock, 10)
      const finalStock = Number.isFinite(parsedStock) ? parsedStock : 10

      const newProduct = {
        name: formData.name.trim(),
        slug: slug,
        common_name: (formData.common_name || `${formData.name} • ${formData.sub_category}`).trim(),
        category: formData.category,
        sub_category: formData.sub_category,
        origin_tag: formData.origin_tag,
        temperament: formData.temperament || 'Docile',
        price: basePriceNum,
        stock: finalStock,
        is_low_stock: finalStock < 5,
        is_featured: false,
        ref_number: formData.ref_number,
        image: primaryPhoto,
        thumbnail: compactThumb,
        images: finalPhotosList,
        description: descWithSizes
      }

      // Try inserting full payload with variants column and images column
      let insertPayload = { ...newProduct }
      if (variantsPayload) {
        insertPayload.variants = variantsPayload
      }

      let res = await supabase.from('products').insert([insertPayload]).select('*')

      // Fallback 1: If variants column doesn't exist, insert without variants column (metadata is already in description)
      if (res.error) {
        res = await supabase.from('products').insert([newProduct]).select('*')
      }

      // Fallback 2: If images array column doesn't exist, remove images property and store image list in description
      if (res.error) {
        const withoutImagesCol = { ...newProduct, description: descWithImagesFallback }
        delete withoutImagesCol.images
        res = await supabase.from('products').insert([withoutImagesCol]).select('*')
      }

      // Fallback 3: If custom fields don't exist in schema, retry with standard core columns
      if (res.error) {
        const corePayload = {
          name: newProduct.name,
          slug: newProduct.slug,
          category: newProduct.category,
          price: newProduct.price,
          stock: newProduct.stock,
          image: newProduct.image,
          thumbnail: newProduct.thumbnail,
          description: descWithImagesFallback
        }
        res = await supabase.from('products').insert([corePayload]).select('*')
      }

      // Fallback 4: Bare essential columns
      if (res.error) {
        const barePayload = {
          name: newProduct.name,
          category: newProduct.category,
          price: newProduct.price,
          stock: newProduct.stock,
          image: newProduct.image,
          thumbnail: newProduct.thumbnail
        }
        res = await supabase.from('products').insert([barePayload]).select('*')
      }

      if (res.error) {
        console.error('Supabase product insert error:', res.error)
        throw new Error(res.error.message || 'Failed to save specimen to database')
      }

      const createdItem = (res.data && res.data[0])
        ? res.data[0]
        : { ...newProduct, created_at: new Date().toISOString() }

      if (createdItem.id) {
        unmarkProductDeleted(createdItem.id)
      }
      primeProductCache(createdItem)

      toast.success(`Specimen "${formData.name}" added to Conservatory & Shop!`)
      if (onSpecimenAdded) onSpecimenAdded(createdItem)

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('tocos:data_changed'))
        window.dispatchEvent(new Event('storage'))
      }

      // Reset form
      setFormData({
        name: '',
        common_name: '',
        category: 'Tarantulas',
        sub_category: 'Terrestrial',
        origin_tag: 'NEW WORLD',
        temperament: 'Docile',
        price: '',
        stock: '10',
        description: '',
        ref_number: `AR-${Math.floor(1000 + Math.random() * 9000)}-A`,
        image: 'https://images.unsplash.com/photo-1589464980073-f3d8e1d8e6ba?w=600&fit=crop'
      })
      setPhotos(['https://images.unsplash.com/photo-1589464980073-f3d8e1d8e6ba?w=600&fit=crop'])
      setSizeVariants(DEFAULT_SIZES_BY_CATEGORY['Tarantulas'])

      onClose()
    } catch (err) {
      console.error('Add specimen error:', err)
      toast.error(`Database Error: ${err.message || 'Could not insert specimen into Supabase'}`)
    } finally {
      setSubmitting(false)
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl w-full max-w-2xl max-h-[92dvh] overflow-y-auto shadow-2xl animate-in fade-in zoom-in-95 duration-200 font-hanken">
        <div className="px-5 sm:px-8 py-4 sm:py-5 bg-[#FAF8F5] border-b border-[#E5E2DC] flex justify-between items-center sticky top-0 z-10">
          <div>
            <h2 className="text-xl sm:text-2xl font-libre font-bold text-[#163422]">
              Add New Specimen
            </h2>
            <p className="text-xs text-[#6E756F] mt-0.5">
              Create a new live specimen with custom description and size-based pricing.
            </p>
          </div>
          <button onClick={onClose} className="text-[#6E756F] hover:text-[#163422] cursor-pointer p-1.5 rounded-md hover:bg-gray-100 shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-8 space-y-5">
          {/* Scientific Name & Base Price */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-bold text-[#6E756F] uppercase tracking-wider mb-1.5">
                SCIENTIFIC NAME *
              </label>
              <input
                type="text"
                name="name"
                placeholder="e.g. Poecilotheria metallica"
                value={formData.name}
                onChange={handleChange}
                className="w-full bg-white border border-[#E5E2DC] rounded-md px-3.5 py-2.5 text-xs font-bold text-[#1C1B1B] focus:outline-none focus:border-[#163422]"
                required
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-[#6E756F] uppercase tracking-wider mb-1.5">
                BASE PRICE (₹) *
              </label>
              <input
                type="number"
                name="price"
                placeholder="28000"
                value={formData.price}
                onChange={handleChange}
                className="w-full bg-white border border-[#E5E2DC] rounded-md px-3.5 py-2.5 text-xs text-[#1C1B1B] focus:outline-none focus:border-[#163422]"
                required
              />
            </div>
          </div>

          {/* Common Name & Details */}
          <div>
            <label className="block text-[10px] font-bold text-[#6E756F] uppercase tracking-wider mb-1.5">
              COMMON NAME & DETAILS
            </label>
            <input
              type="text"
              name="common_name"
              placeholder="e.g. Gooty Sapphire Ornamental • Juvenile Female"
              value={formData.common_name}
              onChange={handleChange}
              className="w-full bg-white border border-[#E5E2DC] rounded-md px-3.5 py-2.5 text-xs text-[#1C1B1B] focus:outline-none focus:border-[#163422]"
            />
          </div>

          {/* Manual Specimen Description */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-[10px] font-bold text-[#6E756F] uppercase tracking-wider">
                SPECIMEN DESCRIPTION (SHOWS IN PRODUCT DETAILS)
              </label>
              <span className="text-[10px] text-[#6E756F] italic">Shows on Product Page</span>
            </div>
            <textarea
              name="description"
              rows={3}
              placeholder="e.g. Stunning arboreal tarantula endemic to deciduous forest in Andhra Pradesh, India. Renowned for its radiant sapphire-blue iridescent hues and lightning speed. Recommended for experienced collectors."
              value={formData.description}
              onChange={handleChange}
              className="w-full bg-white border border-[#E5E2DC] rounded-md px-3.5 py-2.5 text-xs text-[#1C1B1B] focus:outline-none focus:border-[#163422] resize-y leading-relaxed"
            />
          </div>

          {/* Category, Origin, Specimen Type & Initial Stock */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-bold text-[#6E756F] uppercase tracking-wider mb-1.5">
                CATEGORY
              </label>
              <select
                name="category"
                value={formData.category}
                onChange={handleChange}
                className="w-full bg-white border border-[#E5E2DC] rounded-md px-3 py-2 text-xs font-semibold text-[#1C1B1B]"
              >
                <option value="Tarantulas">Tarantulas</option>
                <option value="Enclosures">Enclosures</option>
                <option value="Bioactive">Bioactive</option>
                <option value="Feeders">Feeders</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-[#6E756F] uppercase tracking-wider mb-1.5">
                ORIGIN / TYPE
              </label>
              <select
                name="origin_tag"
                value={formData.origin_tag}
                onChange={handleChange}
                className="w-full bg-white border border-[#E5E2DC] rounded-md px-3 py-2 text-xs font-semibold text-[#1C1B1B]"
              >
                <option value="NEW WORLD">NEW WORLD</option>
                <option value="OLD WORLD">OLD WORLD</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-[#6E756F] uppercase tracking-wider mb-1.5">
                TEMPERAMENT
              </label>
              <select
                name="temperament"
                value={formData.temperament}
                onChange={handleChange}
                className="w-full bg-white border border-[#E5E2DC] rounded-md px-3 py-2 text-xs font-semibold text-[#1C1B1B]"
              >
                <option value="Docile">Docile</option>
                <option value="Skittish">Skittish</option>
                <option value="Defensive">Defensive</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-[#6E756F] uppercase tracking-wider mb-1.5">
                INITIAL STOCK
              </label>
              <input
                type="number"
                name="stock"
                value={formData.stock}
                onChange={handleChange}
                className="w-full bg-white border border-[#E5E2DC] rounded-md px-3.5 py-2 text-xs text-[#1C1B1B]"
              />
            </div>
          </div>

          {/* Product Photos Section (Max 4 Photos) */}
          <div className="pt-2 border-t border-[#E5E2DC]">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-[#163422]" />
                  <h4 className="text-xs font-bold text-[#163422] uppercase tracking-wider">
                    Product Photos ({photos.filter(p => p && p.trim()).length}/4)
                  </h4>
                </div>
                <p className="text-[11px] text-[#6E756F] mt-0.5">
                  Add up to 4 photos. First photo is the main cover image. Upload from device or paste image URLs.
                </p>
              </div>

              {photos.length < 4 && (
                <button
                  type="button"
                  onClick={handleAddPhoto}
                  className="px-2.5 py-1.5 bg-[#FAF8F5] hover:bg-gray-100 border border-[#E5E2DC] text-[#163422] text-[11px] font-bold rounded flex items-center gap-1 cursor-pointer transition"
                >
                  <Plus className="w-3.5 h-3.5 text-[#163422]" />
                  <span>Add Photo ({photos.length}/4)</span>
                </button>
              )}
            </div>

            <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
              {photos.map((photoUrl, idx) => (
                <div key={idx} className="flex flex-col sm:flex-row items-start sm:items-center gap-3 bg-[#FAF8F5] p-2.5 rounded-md border border-[#E5E2DC]">
                  {/* Photo Preview Thumbnail */}
                  <div className="w-16 h-16 rounded border border-[#E5E2DC] bg-white overflow-hidden shrink-0 relative flex items-center justify-center">
                    {photoUrl ? (
                      <img src={photoUrl} alt={`Photo ${idx + 1}`} className="w-full h-full object-cover" />
                    ) : (
                      <ImageIcon className="w-6 h-6 text-gray-300" />
                    )}
                    {idx === 0 && (
                      <span className="absolute bottom-0 inset-x-0 bg-[#163422] text-white text-[8px] font-bold text-center py-0.5 uppercase tracking-wider">
                        Cover
                      </span>
                    )}
                  </div>

                  {/* Photo Input Controls */}
                  <div className="flex-1 w-full flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[9px] font-bold text-[#6E756F] uppercase">
                        {idx === 0 ? 'Main Cover Photo (Required)' : `Photo ${idx + 1}`}
                      </label>
                      <label className="text-[10px] text-[#163422] font-semibold hover:underline cursor-pointer flex items-center gap-1">
                        <Upload className="w-3 h-3" />
                        <span>Upload from device</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleFileUpload(idx, e.target.files?.[0])}
                        />
                      </label>
                    </div>
                    <input
                      type="text"
                      placeholder="Paste image URL (or click upload from device)..."
                      value={photoUrl}
                      onChange={(e) => handlePhotoChange(idx, e.target.value)}
                      className="w-full bg-white border border-[#E5E2DC] rounded px-2.5 py-1.5 text-xs text-[#1C1B1B] font-mono focus:outline-none focus:border-[#163422]"
                    />
                  </div>

                  {/* Remove Photo Button */}
                  {photos.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemovePhoto(idx)}
                      className="p-2 text-gray-400 hover:text-red-600 rounded cursor-pointer transition self-end sm:self-center"
                      title="Remove this photo"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Custom Sizes & Pricing Section */}
          <div className="pt-2 border-t border-[#E5E2DC]">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-[#163422]" />
                  <h4 className="text-xs font-bold text-[#163422] uppercase tracking-wider">
                    Sizes & Custom Pricing
                  </h4>
                </div>
                <p className="text-[11px] text-[#6E756F] mt-0.5">
                  Define custom size options. The customer will see these options and the price will change according to the size selected.
                </p>
              </div>

              <button
                type="button"
                onClick={handleAddSizeRow}
                className="px-2.5 py-1.5 bg-[#FAF8F5] hover:bg-gray-100 border border-[#E5E2DC] text-[#163422] text-[11px] font-bold rounded flex items-center gap-1 cursor-pointer transition"
              >
                <Plus className="w-3.5 h-3.5 text-[#163422]" />
                <span>Add Size</span>
              </button>
            </div>

            <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
              {sizeVariants.map((variant, index) => (
                <div key={variant.id} className="flex items-center gap-2 bg-[#FAF8F5] p-2.5 rounded-md border border-[#E5E2DC]">
                  <div className="flex-1 min-w-0">
                    <label className="block text-[9px] font-bold text-[#6E756F] uppercase mb-1 truncate">
                      Option / Size {index + 1}
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 0 - 1 cm (Sling)"
                      value={variant.size}
                      onChange={(e) => handleSizeChange(variant.id, 'size', e.target.value)}
                      className="w-full bg-white border border-[#E5E2DC] rounded px-2.5 py-1.5 text-xs text-[#1C1B1B] font-medium focus:outline-none focus:border-[#163422]"
                    />
                  </div>

                  <div className="w-24 sm:w-36 shrink-0">
                    <label className="block text-[9px] font-bold text-[#6E756F] uppercase mb-1 truncate">
                      Price (₹)
                    </label>
                    <input
                      type="number"
                      placeholder={formData.price ? String(formData.price) : 'Price in ₹'}
                      value={variant.price}
                      onChange={(e) => handleSizeChange(variant.id, 'price', e.target.value)}
                      className="w-full bg-white border border-[#E5E2DC] rounded px-2.5 py-1.5 text-xs text-[#1C1B1B] font-bold focus:outline-none focus:border-[#163422]"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemoveSizeRow(variant.id)}
                    className="p-2 text-gray-400 hover:text-red-600 rounded cursor-pointer transition mt-4"
                    title="Remove this size option"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}

              {sizeVariants.length === 0 && (
                <div className="p-4 text-center border border-dashed border-[#E5E2DC] rounded-md text-xs text-[#6E756F]">
                  No custom sizes added. Click &quot;Add Size&quot; above to create size options with custom pricing.
                </div>
              )}
            </div>
          </div>

          {/* Form Actions */}
          <div className="pt-4 border-t border-[#E5E2DC] flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 border border-[#E5E2DC] text-[#1C1B1B] hover:bg-gray-50 rounded-md font-bold text-xs uppercase cursor-pointer"
            >
              CANCEL
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 bg-[#163422] hover:bg-[#0D2316] text-white rounded-md font-bold text-xs uppercase shadow-xs cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'SAVING...' : 'SAVE SPECIMEN'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default AddSpecimenModal

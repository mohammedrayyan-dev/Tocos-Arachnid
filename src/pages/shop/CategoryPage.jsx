import { useEffect, useState } from "react"
import Container from "../../components/common/Container"
import ProductCard from "../../components/ProductCard"
import { useParams } from "react-router-dom"
import { getProductsBySubCategory, getProductsByCategory } from "../../data/productService"
import FilterBar from "../../components/FilterBar"

const CategoryPage = () => {
  const { category, subCategory } = useParams()

  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState({
    species: "All Species",
    priceRange: "All Prices",
    temperament: "Any",
    careLevel: "All Levels",
    sortBy: "Newest Arrivals"
  })

  const formatLabel = (slug) =>
    slug
      ? slug
          .split("-")
          .map((word) => word[0].toUpperCase() + word.slice(1))
          .join(" ")
      : ""

  const categoryLabel = formatLabel(category)
  const subCategoryLabel = subCategory ? formatLabel(subCategory) : categoryLabel

  const selectValue = (key, value) => {
    setSelected((prev) => ({
      ...prev,
      [key]: value
    }))
  }

  const filterProducts = (products, selected) => {
    return products.filter((p) => {
      // 1. Species / Residence filter
      const matchSpecies =
        !selected.species ||
        selected.species === "All Species" ||
        selected.species === "All" ||
        p.residence?.toLowerCase() === selected.species.toLowerCase() ||
        p.sub_category?.toLowerCase() === selected.species.toLowerCase() ||
        p.origin_tag?.toLowerCase() === selected.species.toLowerCase() ||
        p.category?.toLowerCase() === selected.species.toLowerCase() ||
        p.name?.toLowerCase().includes(selected.species.toLowerCase())

      // 2. Price Range filter
      const numericPrice = Number(p.price) || 0
      let matchPrice = true
      if (selected.priceRange === "Under ₹5,000" || selected.priceRange === "Under ₹1,000") matchPrice = numericPrice < 5000
      else if (selected.priceRange === "₹5,000 - ₹15,000" || selected.priceRange === "₹1,000 - ₹3,000") matchPrice = numericPrice >= 5000 && numericPrice <= 15000
      else if (selected.priceRange === "₹15,000 - ₹25,000" || selected.priceRange === "₹3,000 - ₹5,000") matchPrice = numericPrice >= 15000 && numericPrice <= 25000
      else if (selected.priceRange === "Over ₹25,000" || selected.priceRange === "Over ₹5,000") matchPrice = numericPrice > 25000

      // 3. Temperament filter
      const matchTemperament =
        !selected.temperament ||
        selected.temperament === "Any" ||
        p.temperament?.toLowerCase() === selected.temperament.toLowerCase() ||
        (p.temperament && p.temperament.toLowerCase().includes(selected.temperament.toLowerCase()))

      // 4. Care Level filter
      const matchCareLevel =
        !selected.careLevel ||
        selected.careLevel === "All Levels" ||
        (selected.careLevel === "Beginner" && (p.care_level?.toLowerCase().includes("beginner") || !p.care_level)) ||
        (selected.careLevel === "Intermediate" && (p.care_level?.toLowerCase().includes("intermediate") || p.care_level?.toLowerCase().includes("collector"))) ||
        (selected.careLevel === "Advanced" && (p.care_level?.toLowerCase().includes("collector") || p.care_level?.toLowerCase().includes("advanced") || p.care_level?.toLowerCase().includes("expert")))

      return matchSpecies && matchPrice && matchTemperament && matchCareLevel
    })
  }

  const sortProducts = (products, sortBy) => {
    const copy = [...products]
    if (sortBy === "Price: Low to High") return copy.sort((a, b) => a.price - b.price)
    if (sortBy === "Price: High to Low") return copy.sort((a, b) => b.price - a.price)
    if (sortBy === "Name: A to Z") return copy.sort((a, b) => a.name.localeCompare(b.name))
    return copy
  }

  const visibleProducts = sortProducts(filterProducts(products, selected), selected.sortBy)

  useEffect(() => {
    let isCurrent = true

    const load = async () => {
      setLoading(true)
      let data = []
      if (subCategoryLabel && subCategoryLabel !== categoryLabel) {
        data = await getProductsBySubCategory(subCategoryLabel)
      } else {
        data = await getProductsByCategory(categoryLabel)
      }
      if (isCurrent) {
        setProducts(data)
        setLoading(false)
      }
    }
    load()

    const handleSync = () => load()
    window.addEventListener("tocos:data_changed", handleSync)
    window.addEventListener("storage", handleSync)

    return () => {
      isCurrent = false
      window.removeEventListener("tocos:data_changed", handleSync)
      window.removeEventListener("storage", handleSync)
    }
  }, [subCategoryLabel, categoryLabel])

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <p className="font-hanken text-sm text-[#6B7280]">Loading products...</p>
      </div>
    )
  }

  return (
    <div className="bg-white py-6 min-h-screen">
      <Container>
        <div className="flex flex-col gap-2 mt-4 mb-6">
          <h1 className="font-libre font-bold text-[#163422] text-3xl sm:text-4xl lg:text-5xl">
            {subCategoryLabel || categoryLabel}
          </h1>
          <p className="font-hanken text-base text-[#424843]">
            {categoryLabel} Collection
          </p>
        </div>

        <FilterBar selected={selected} onSelect={selectValue} />

        <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 md:gap-6 mt-6 pb-16">
          {visibleProducts.length > 0 ? (
            visibleProducts.map((p) => (
              <ProductCard key={p.id} product={p} fromLabel={subCategoryLabel || categoryLabel} />
            ))
          ) : (
            <div className="col-span-full py-16 text-center font-hanken">
              <p className="font-libre text-xl font-bold text-[#163422] mb-1.5">
                No Specimens in {subCategoryLabel || categoryLabel}
              </p>
              <p className="text-xs text-[#6E756F] max-w-md mx-auto">
                No active listings currently assigned to this category. As new specimens are added to inventory, they will appear here.
              </p>
            </div>
          )}
        </div>
      </Container>
    </div>
  )
}

export default CategoryPage
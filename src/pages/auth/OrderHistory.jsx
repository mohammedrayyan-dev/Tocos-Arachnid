import { useState, useEffect } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import Container from '../../components/common/Container'
import { toast } from 'sonner'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { filterActiveOrders } from '../../lib/deletionSync'
import { ShoppingBag, Truck, Package, Clock, CheckCircle2, ShieldCheck, MapPin } from 'lucide-react'

import beginnerTarantula from '../../assets/image/beginner-tarantula-care.webp'
import mexicanRedKnee from '../../assets/image/mexican-red-knee.webp'
import brazilianBlack from '../../assets/image/brazilian-black.webp'

import ShipmentTrackingModal from '../../components/orders/ShipmentTrackingModal'

const parsePriceNumber = (val) => {
  if (val === undefined || val === null) return 0
  if (typeof val === 'number') return isNaN(val) ? 0 : val
  const str = String(val).replace(/,/g, '').replace(/[^\d.]/g, '')
  const num = parseFloat(str)
  return isNaN(num) ? 0 : num
}

const getItemImgSrc = (item) => {
  let rawImg = item.thumbnail || item.image || item.products?.thumbnail || (Array.isArray(item.products?.images) && item.products?.images[0])
  if (!rawImg || String(rawImg).includes('placehold.co')) {
    const nameLower = String(item.name || item.products?.name || '').toLowerCase()
    if (nameLower.includes('mexican') || nameLower.includes('hamorii')) {
      return mexicanRedKnee
    } else if (nameLower.includes('brazilian') || nameLower.includes('pulchra')) {
      return brazilianBlack
    } else {
      return beginnerTarantula
    }
  }
  return rawImg
}

const OrderHistory = () => {
  const navigate = useNavigate()
  const { user, loading: authLoading } = useAuth()
  const [liveOrders, setLiveOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [showDetailsModal, setShowDetailsModal] = useState(null)
  const [showTrackingModal, setShowTrackingModal] = useState(null)
  const [isEditingUserUtr, setIsEditingUserUtr] = useState(false)
  const [userUtrInput, setUserUtrInput] = useState('')

  const handleCustomerSubmitUtr = async (order) => {
    const clean = userUtrInput.replace(/\D/g, '')
    if (!clean || clean.length !== 12) {
      toast.error('Please enter an exact 12-digit numeric UPI Transaction ID')
      return
    }

    try {
      const paymentText = `UPI / UTR: ${clean}`
      if (order.rawId && order.rawId.includes('-') && order.rawId.length > 20) {
        await supabase.from('orders').update({ payment_method: paymentText }).eq('id', order.rawId)
      } else if (order.orderNumber) {
        await supabase.from('orders').update({ payment_method: paymentText }).eq('order_number', order.orderNumber)
      }

      const utrMap = JSON.parse(localStorage.getItem('tocos_order_utrs') || '{}')
      if (order.rawId) utrMap[order.rawId] = clean
      if (order.id) utrMap[order.id] = clean
      if (order.orderNumber) utrMap[String(order.orderNumber)] = clean
      localStorage.setItem('tocos_order_utrs', JSON.stringify(utrMap))
      window.dispatchEvent(new Event('storage'))

      setShowDetailsModal(prev => prev ? { ...prev, utrNumber: clean } : null)
      setIsEditingUserUtr(false)
      setUserUtrInput('')
      toast.success('UPI Transaction ID submitted! Reflects live on concierge admin dashboard.')
      fetchUserLiveOrders()
    } catch (e) {
      toast.error('Failed to submit UTR. Please try again.')
    }
  }

  useEffect(() => {
    if (authLoading) return
    fetchUserLiveOrders()

    // 1. Listen for Supabase Real-time updates (admin status changes)
    const channel = supabase
      .channel('user-orders-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        fetchUserLiveOrders()
      })
      .subscribe()

    // 2. Listen for Local Storage events (cross-tab admin changes)
    const handleStorageChange = () => {
      fetchUserLiveOrders()
    }
    window.addEventListener('storage', handleStorageChange)

    return () => {
      supabase.removeChannel(channel)
      window.removeEventListener('storage', handleStorageChange)
    }
  }, [user, authLoading])

  const fetchUserLiveOrders = async () => {
    try {
      setLoading(true)
      let allOrders = []

      // Fetch from Supabase Database for permanent persistence
      try {
        const { data, error } = await supabase
          .from('orders')
          .select('*, order_items(*, products(*))')
          .order('created_at', { ascending: false })

        if (!error && data && Array.isArray(data)) {
          allOrders.push(...filterActiveOrders(data))
        }
      } catch (e) {
        console.warn("DB orders fetch notice:", e)
      }

      // 3. Filter orders belonging to current user (matching user.id or user.email case-insensitively)
      const userEmailLower = user?.email ? String(user.email).toLowerCase().trim() : ''
      const userId = user?.id ? String(user.id) : ''

      const userFilteredOrders = allOrders.filter(o => {
        if (!o || !o.id) return false
        const orderEmailLower = (o.customer_email || o.email) ? String(o.customer_email || o.email).toLowerCase().trim() : ''
        const orderUserId = o.user_id ? String(o.user_id) : ''

        const matchesEmail = userEmailLower && orderEmailLower && userEmailLower === orderEmailLower
        const matchesId = userId && orderUserId && userId === orderUserId

        if (userEmailLower || userId) {
          return matchesEmail || matchesId
        }
        return true
      })

      // 4. Deduplicate by order ID
      const combinedMap = new Map()
      userFilteredOrders.forEach(o => {
        const cleanId = String(o.id).startsWith('#') ? String(o.id) : `#${o.id}`
        if (!combinedMap.has(cleanId) || (Array.isArray(o.items) && o.items.length > 0)) {
          combinedMap.set(cleanId, o)
        }
      })

      const combinedList = Array.from(combinedMap.values())
      const statusOverrides = JSON.parse(localStorage.getItem('tocos_order_status_overrides') || '{}')
      const utrMap = JSON.parse(localStorage.getItem('tocos_order_utrs') || '{}')

      const extractUtr = (str) => {
        if (!str) return ''
        const m = String(str).match(/\b\d{12}\b/)
        return m ? m[0] : ''
      }

      const mapped = combinedList.map(o => {
        const rawAmt = o.total_amount || o.amount || o.rawTotalAmount || 0
        const numericPrice = parsePriceNumber(rawAmt)
        const displayPrice = numericPrice > 0 ? `₹${numericPrice.toLocaleString('en-IN')}` : (typeof rawAmt === 'string' ? rawAmt : '₹0')
        const rawId = o.id || o.order_id || o.orderId || 'ORD'
        const shortOrderId = o.order_number 
          ? `#TOC-${String(o.order_number).padStart(4, '0')}`
          : `#TOC-${String(rawId).replace(/^#/, '').slice(0, 6).toUpperCase()}`

        const overrideStatus = statusOverrides[rawId] || statusOverrides[shortOrderId] || (o.order_number ? statusOverrides[String(o.order_number)] : null)
        let resolvedStatus = overrideStatus || o.status || 'Pending'
        if (resolvedStatus.toLowerCase() === 'placed') resolvedStatus = 'Pending'

        const utrFromStore = utrMap[rawId] || utrMap[shortOrderId] || (o.order_number ? utrMap[String(o.order_number)] : '')
        const resolvedUtr = utrFromStore || o.utr_number || o.utrNumber || o.utr || extractUtr(o.payment_method) || extractUtr(o.shipping_landmark) || 'Verified'

        return {
          id: shortOrderId,
          rawId: rawId,
          orderNumber: o.order_number,
          state: o.shipping_city || o.shipping_state || o.shipping_address?.split(',').slice(-1)[0] || 'Tamil Nadu',
          date: new Date(o.created_at || Date.now()).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
          rawCreatedAt: o.created_at || new Date().toISOString(),
          totalPrice: displayPrice,
          numericPrice: numericPrice,
          status: resolvedStatus,
          utrNumber: resolvedUtr,
          address: o.shipping_address || 'Address on file',
          items: Array.isArray(o.items) && o.items.length ? o.items : [
            {
              id: 1,
              name: o.shipping_name ? `${o.shipping_name}'s Specimen Order` : 'Toco Specimen Order',
              scientific_name: 'Conservatory Specimen',
              subDetails: 'Live Specimen',
              quantity: 1,
              thumbnail: beginnerTarantula
            }
          ]
        }
      })

      mapped.sort((a, b) => new Date(b.rawCreatedAt) - new Date(a.rawCreatedAt))

      setLiveOrders(mapped)
    } catch (e) {
      console.warn('Order history query error:', e)
      setLiveOrders([])
    } finally {
      setLoading(false)
    }
  }

  const totalInvested = liveOrders.reduce((sum, o) => sum + (o.numericPrice || 0), 0)

  const getStatusBadge = (statusStr) => {
    const s = String(statusStr || 'Pending').trim().toLowerCase()
    if (s === 'delivered') {
      return { label: 'Package Delivered', bg: 'bg-[#EAF5ED] text-[#163422] border-[#C6E6CE]' }
    } else if (s === 'shipped') {
      return { label: 'Dispatched / Shipped', bg: 'bg-[#EAF5ED] text-[#163422] border-[#C6E6CE]' }
    } else if (s === 'health check') {
      return { label: 'Specimen Health Check', bg: 'bg-[#E0F2FE] text-[#0369A1] border-[#BAE6FD]' }
    } else if (s === 'confirmed' || s === 'processing') {
      return { label: 'Payment Verified', bg: 'bg-[#EAF5ED] text-[#163422] border-[#C6E6CE]' }
    } else if (s === 'cancelled') {
      return { label: 'Order Cancelled', bg: 'bg-[#FEF2F2] text-[#991B1B] border-[#FCA5A5]' }
    } else {
      return { label: 'Order Initiated', bg: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]' }
    }
  }

  return (
    <>
      <div className="min-h-screen bg-[#FCF9F8] py-10 mb-16 font-hanken">
        <Container>
          {/* Main Title */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
            <div>
              <h1 className="font-libre text-3xl md:text-4xl font-bold text-[#163422]">
                My Order History
              </h1>
              <p className="text-xs text-[#6E756F] mt-1 flex items-center gap-2">
                <span>Showing live synced orders for <strong className="text-[#1C1B1B]">{user?.email}</strong></span>
                <span className="w-2 h-2 rounded-full bg-[#163422] animate-pulse"></span>
              </p>
            </div>

            <button
              onClick={() => navigate('/shop-all')}
              className="px-4 py-2 bg-[#163422] hover:bg-[#0D2316] text-white rounded-md text-xs font-bold uppercase tracking-wider cursor-pointer w-fit shadow-xs"
            >
              Browse Specimen Shop
            </button>
          </div>

          {/* Summary Stat Cards */}
          <div className="bg-[#FAF8F5] border border-[#E5E2DC] rounded-md p-4 grid grid-cols-1 md:grid-cols-2 gap-4 mb-8 divide-y md:divide-y-0 md:divide-x divide-[#E5E2DC] shadow-xs">
            {/* Stat 1: Lifetime Orders */}
            <div className="flex items-center gap-4 pr-4 py-1">
              <div className="w-12 h-12 rounded-md bg-[#163422] flex items-center justify-center text-white shrink-0 shadow-xs">
                <ShoppingBag className="w-5 h-5 text-white" />
              </div>
              <div>
                <p className="font-hanken font-bold text-[10px] text-[#6E756F] uppercase tracking-[0.18em]">
                  YOUR LIFETIME ORDERS
                </p>
                <p className="font-libre text-3xl font-bold text-[#1C1B1B]">
                  {liveOrders.length}
                </p>
              </div>
            </div>

            {/* Stat 2: Total Invested */}
            <div className="flex items-center gap-4 md:pl-6 py-1">
              <div className="w-12 h-12 rounded-md bg-[#FCECD9] border border-[#F5D8B6] flex items-center justify-center text-[#785832] shrink-0 shadow-xs">
                <Truck className="w-5 h-5 text-[#785832]" />
              </div>
              <div>
                <p className="font-hanken font-bold text-[10px] text-[#6E756F] uppercase tracking-[0.18em]">
                  TOTAL INVESTED
                </p>
                <p className="font-libre text-3xl font-bold text-[#1C1B1B]">
                  ₹{totalInvested.toLocaleString('en-IN')}.00
                </p>
              </div>
            </div>
          </div>

          {/* Orders Stack or Empty State */}
          {loading ? (
            <div className="bg-white border border-[#E5E2DC] rounded-md p-12 text-center text-xs text-[#6E756F]">
              Syncing live order updates...
            </div>
          ) : liveOrders.length === 0 ? (
            <div className="bg-white border border-dashed border-[#E5E2DC] rounded-xl p-12 text-center flex flex-col items-center justify-center gap-3 shadow-xs">
              <div className="w-14 h-14 rounded-full bg-[#EAF5ED] flex items-center justify-center text-[#163422]">
                <Package className="w-7 h-7" />
              </div>
              <h2 className="font-libre text-2xl font-bold text-[#163422]">
                No Orders Placed Yet
              </h2>
              <p className="font-hanken text-xs text-[#6E756F] max-w-md leading-relaxed">
                You haven't placed any orders with <strong>{user?.email}</strong> yet. Explore our conservatory specimen collection to make your first purchase!
              </p>
              <button
                onClick={() => navigate('/shop-all')}
                className="mt-2 px-6 py-3 bg-[#163422] hover:bg-[#0D2316] text-white font-bold text-xs uppercase tracking-wider rounded-md transition cursor-pointer shadow-xs"
              >
                Start Shopping Now
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              {liveOrders.map((order) => {
                const badge = getStatusBadge(order.status)
                return (
                  <div 
                    key={order.id} 
                    className="bg-white border border-[#E5E2DC] rounded-md p-5 md:p-6 shadow-xs hover:shadow-md transition duration-200"
                  >
                    {/* Header Information Row */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pb-4 border-b border-[#E5E2DC] mb-5 font-hanken">
                      <div>
                        <p className="text-[10px] font-bold text-[#6E756F] uppercase tracking-[0.14em]">Order Number</p>
                        <p className="text-sm font-bold text-[#163422] mt-0.5">{order.id}</p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-[#6E756F] uppercase tracking-[0.14em]">City / State</p>
                        <p className="text-sm font-semibold text-[#1C1B1B] mt-0.5">{order.state}</p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-[#6E756F] uppercase tracking-[0.14em]">Date</p>
                        <p className="text-sm font-medium text-[#525B54] mt-0.5">{order.date}</p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-[#6E756F] uppercase tracking-[0.14em]">Total Price</p>
                        <p className="text-sm font-bold text-[#163422] mt-0.5">{order.totalPrice}</p>
                      </div>
                    </div>

                    {/* Main Order Item Info & Action Row */}
                    <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                      <div className="flex flex-col gap-3 min-w-0 flex-1">
                        {order.items.map((item, idx) => (
                          <div key={idx} className="flex items-center gap-4 min-w-0">
                            <img 
                              src={getItemImgSrc(item)} 
                              alt={item.name} 
                              className="w-16 h-16 object-cover rounded-md border border-[#E5E2DC] shrink-0 bg-[#FAF8F5]"
                              onError={(e) => {
                                e.currentTarget.src = beginnerTarantula
                              }}
                            />
                            <div className="min-w-0 flex-1">
                              <h3 className="font-libre text-base sm:text-lg font-bold text-[#163422] leading-snug truncate">
                                {item.name || item.products?.name} {item.scientific_name && <span className="font-hanken font-normal text-xs text-[#525B54]">({item.scientific_name})</span>}
                              </h3>
                              <div className="font-hanken text-xs text-[#6E756F] mt-0.5 flex items-center gap-2">
                                <span>{item.subDetails || item.category || 'Live Specimen'}</span>
                                <span className="bg-[#FAF8F5] border border-[#E5E2DC] text-[#163422] font-bold text-[11px] px-2 py-0.5 rounded shrink-0">
                                  Qty: {item.quantity || 1}
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}

                        {/* Delivery Address display on card with proper word wrap */}
                        <div className="mt-1 pt-2.5 border-t border-[#E5E2DC]/70 flex items-start gap-2 text-xs text-[#525B54]">
                          <MapPin className="w-3.5 h-3.5 text-[#163422] shrink-0 mt-0.5" />
                          <p className="font-medium leading-relaxed wrap-break-word min-w-0 flex-1">
                            <strong className="text-[#163422] font-semibold">Delivery Address:</strong> {order.address}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 w-full md:w-auto mt-2 md:mt-0">
                        {/* Status Badge */}
                        <span className={`px-3.5 py-1.5 rounded-full font-hanken text-xs font-bold text-center uppercase tracking-wider border shrink-0 ${badge.bg}`}>
                          {badge.label}
                        </span>

                        {/* Action Buttons */}
                        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                          <button
                            onClick={() => setShowTrackingModal(order)}
                            className="px-3.5 py-2 border border-[#163422] text-[#163422] hover:bg-[#163422] hover:text-white font-hanken font-bold text-xs uppercase tracking-wider rounded-md transition cursor-pointer text-center"
                          >
                            Track Shipment
                          </button>
                          <button
                            onClick={() => setShowDetailsModal(order)}
                            className="px-3.5 py-2 bg-[#163422] hover:bg-[#0D2316] text-white font-hanken font-bold text-xs uppercase tracking-wider rounded-md transition cursor-pointer text-center"
                          >
                            View Details
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

        </Container>
      </div>

      {/* Shipment Tracking Modal */}
      {showTrackingModal && (
        <ShipmentTrackingModal
          isOpen={!!showTrackingModal}
          order={showTrackingModal}
          onClose={() => setShowTrackingModal(null)}
          onRefresh={fetchUserLiveOrders}
        />
      )}

      {/* Order Details Modal with 5-Step Timeline */}
      {showDetailsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 font-hanken">
          <div className="bg-white rounded-xl max-w-lg w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 border border-[#E5E2DC] shadow-2xl animate-in fade-in zoom-in duration-200">
            <div className="flex justify-between items-center pb-4 border-b border-[#E5E2DC]">
              <div className="flex-1 min-w-0 pr-2">
                <h3 className="font-libre text-xl font-bold text-[#163422]">
                  Order Details ({showDetailsModal.id})
                </h3>
                {isEditingUserUtr ? (
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="text"
                      value={userUtrInput}
                      onChange={(e) => setUserUtrInput(e.target.value.replace(/\D/g, '').slice(0, 12))}
                      placeholder="12-digit UPI UTR"
                      maxLength={12}
                      className="px-2.5 py-1 text-xs font-mono font-bold border border-[#C2C8C0] rounded bg-[#FAF8F5] focus:outline-none focus:border-[#163422] w-36"
                      autoFocus
                    />
                    <button
                      onClick={() => handleCustomerSubmitUtr(showDetailsModal)}
                      className="px-2.5 py-1 bg-[#163422] text-white text-[11px] font-bold rounded cursor-pointer"
                    >
                      Submit UTR
                    </button>
                    <button
                      onClick={() => { setIsEditingUserUtr(false); setUserUtrInput('') }}
                      className="px-2 py-1 bg-gray-100 text-[#525B54] text-[11px] font-bold rounded cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 mt-0.5">
                    <p className="text-[11px] text-[#6E756F]">
                      UPI Transaction ID:{' '}
                      <span className="font-mono font-bold text-[#163422]">
                        {showDetailsModal.utrNumber || 'Awaiting Submission'}
                      </span>
                    </p>
                    {(!showDetailsModal.utrNumber || !/^\d{12}$/.test(showDetailsModal.utrNumber)) && (
                      <button
                        onClick={() => { setIsEditingUserUtr(true); setUserUtrInput('') }}
                        className="text-[10px] text-[#163422] font-bold underline cursor-pointer hover:text-black"
                      >
                        + Submit UTR
                      </button>
                    )}
                  </div>
                )}
              </div>
              <button 
                onClick={() => setShowDetailsModal(null)}
                className="text-[#6E756F] hover:text-black font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* 5-Step Fulfillment Progress Timeline inside User Modal */}
            <div className="py-5 border-b border-[#E5E2DC]">
              <h4 className="text-xs font-bold text-[#163422] uppercase tracking-wider mb-4">
                Fulfillment Status Timeline
              </h4>

              <div className="relative pl-6 space-y-4 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-[#E5E2DC]">
                {/* Step 1 */}
                <div className="relative flex items-start gap-3">
                  <div className="absolute -left-6 top-0.5 w-4 h-4 rounded-full bg-[#163422] text-white flex items-center justify-center text-[10px]">
                    ✓
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#163422]">1. Order Initiated</p>
                    <p className="text-[11px] text-[#525B54]">Order queued & UTR submitted</p>
                  </div>
                </div>

                {/* Step 2 */}
                <div className="relative flex items-start gap-3">
                  <div className={`absolute -left-6 top-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${
                    ['confirmed', 'health check', 'shipped', 'delivered'].includes(showDetailsModal.status.toLowerCase())
                      ? 'bg-[#163422] text-white'
                      : 'bg-white border-2 border-[#E5E2DC] text-transparent'
                  }`}>
                    ✓
                  </div>
                  <div>
                    <p className={`text-xs font-bold ${['confirmed', 'health check', 'shipped', 'delivered'].includes(showDetailsModal.status.toLowerCase()) ? 'text-[#163422]' : 'text-[#9CA3AF]'}`}>
                      2. Payment Verified & Confirmed
                    </p>
                    <p className="text-[11px] text-[#525B54]">Concierge verified bank payment</p>
                  </div>
                </div>

                {/* Step 3 */}
                <div className="relative flex items-start gap-3">
                  <div className={`absolute -left-6 top-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${
                    ['health check', 'shipped', 'delivered'].includes(showDetailsModal.status.toLowerCase())
                      ? 'bg-[#163422] text-white'
                      : 'bg-white border-2 border-[#E5E2DC] text-transparent'
                  }`}>
                    ✓
                  </div>
                  <div>
                    <p className={`text-xs font-bold ${['health check', 'shipped', 'delivered'].includes(showDetailsModal.status.toLowerCase()) ? 'text-[#163422]' : 'text-[#9CA3AF]'}`}>
                      3. Specimen Health Check
                    </p>
                    <p className="text-[11px] text-[#525B54]">Naturalist vitality assessment & packaging</p>
                  </div>
                </div>

                {/* Step 4 */}
                <div className="relative flex items-start gap-3">
                  <div className={`absolute -left-6 top-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${
                    ['shipped', 'delivered'].includes(showDetailsModal.status.toLowerCase())
                      ? 'bg-[#163422] text-white'
                      : 'bg-white border-2 border-[#E5E2DC] text-transparent'
                  }`}>
                    ✓
                  </div>
                  <div>
                    <p className={`text-xs font-bold ${['shipped', 'delivered'].includes(showDetailsModal.status.toLowerCase()) ? 'text-[#163422]' : 'text-[#9CA3AF]'}`}>
                      4. Dispatched & Shipped
                    </p>
                    <p className="text-[11px] text-[#525B54]">Handed over to express live courier</p>
                  </div>
                </div>

                {/* Step 5 */}
                <div className="relative flex items-start gap-3">
                  <div className={`absolute -left-6 top-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${
                    showDetailsModal.status.toLowerCase() === 'delivered'
                      ? 'bg-[#163422] text-white'
                      : 'bg-white border-2 border-[#E5E2DC] text-transparent'
                  }`}>
                    ✓
                  </div>
                  <div>
                    <p className={`text-xs font-bold ${showDetailsModal.status.toLowerCase() === 'delivered' ? 'text-[#163422]' : 'text-[#9CA3AF]'}`}>
                      5. Package Delivered
                    </p>
                    <p className="text-[11px] text-[#525B54]">Delivered with 100% Live Arrival Guarantee</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="py-4 space-y-2.5 font-hanken text-xs text-[#1C1B1B]">
              <div className="flex items-start gap-2.5 bg-[#FAF8F5] p-3 rounded-lg border border-[#E5E2DC]">
                <MapPin className="w-4 h-4 text-[#163422] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-[#163422] text-xs">Delivery Address:</p>
                  <p className="text-xs text-[#1C1B1B] mt-0.5 leading-relaxed wrap-break-word font-medium">
                    {showDetailsModal.address}
                  </p>
                </div>
              </div>
              <p><strong className="text-[#163422]">Order Date:</strong> {showDetailsModal.date}</p>
              <p><strong className="text-[#163422]">Total Paid:</strong> {showDetailsModal.totalPrice}</p>
            </div>

            <div className="pt-4 border-t border-[#E5E2DC] flex justify-end">
              <button
                onClick={() => setShowDetailsModal(null)}
                className="px-5 py-2 bg-[#163422] text-white font-hanken font-bold text-xs rounded-md cursor-pointer uppercase tracking-wider"
              >
                Close Details
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export default OrderHistory

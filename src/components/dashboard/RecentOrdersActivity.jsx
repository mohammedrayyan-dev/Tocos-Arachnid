import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { filterActiveOrders } from '../../lib/deletionSync'

const RecentOrdersActivity = () => {
  const [recentOrders, setRecentOrders] = useState([])

  useEffect(() => {
    fetchRecentOrders()

    const channel = supabase
      .channel('recent-orders-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => fetchRecentOrders())
      .subscribe()

    const handleSync = () => fetchRecentOrders()
    window.addEventListener('tocos:data_changed', handleSync)
    window.addEventListener('storage', handleSync)

    return () => {
      supabase.removeChannel(channel)
      window.removeEventListener('tocos:data_changed', handleSync)
      window.removeEventListener('storage', handleSync)
    }
  }, [])

  const fetchRecentOrders = async () => {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(10)

      const activeData = (!error && Array.isArray(data)) ? filterActiveOrders(data).slice(0, 6) : []

      if (activeData.length > 0) {
        const mapped = activeData.map(o => {
          const rawId = o.id || o.order_id || o.orderId || '#TA-89241'
          const numTotal = typeof o.total_amount === 'number' ? o.total_amount : parseFloat(String(o.total_amount || o.rawTotalAmount || o.amount || 0).replace(/[^\d.]/g, ''))
          const firstItem = Array.isArray(o.items) && o.items[0] ? (o.items[0].name || o.items[0].products?.name || 'Live Specimen') : 'Live Specimen Purchase'

          const shortId = o.order_number 
            ? `#TOC-${String(o.order_number).padStart(4, '0')}`
            : `#TOC-${String(rawId).replace(/^#/, '').slice(0, 6).toUpperCase()}`

          return {
            orderId: shortId,
            customer: o.shipping_name || o.customer_name || o.recipient || 'Anonymous Customer',
            species: firstItem,
            price: numTotal > 0 ? `₹ ${numTotal.toLocaleString('en-IN')}` : (o.total_amount || '₹ 0'),
            status: o.status || 'Pending'
          }
        })
        setRecentOrders(mapped)
      } else {
        setRecentOrders([])
      }
    } catch (e) {
      console.warn("DB recent orders fetch error:", e)
      setRecentOrders([])
    }
  }

  return (
    <div className="bg-white border border-[#E5E2DC] rounded-xl p-6 shadow-xs font-hanken">
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-libre font-bold text-[#163422]">
          Recent Orders Activity
        </h2>
        <Link 
          to="/admin/orders" 
          className="text-xs font-bold text-[#163422] hover:underline uppercase tracking-wider"
        >
          View All
        </Link>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-[#E5E2DC] bg-[#FAF8F5]">
              <th className="py-3 px-4 font-bold text-[10px] text-[#6E756F] uppercase tracking-wider whitespace-nowrap">
                ORDER ID
              </th>
              <th className="py-3 px-4 font-bold text-[10px] text-[#6E756F] uppercase tracking-wider whitespace-nowrap">
                CUSTOMER
              </th>
              <th className="py-3 px-4 font-bold text-[10px] text-[#6E756F] uppercase tracking-wider whitespace-nowrap">
                DETAILS
              </th>
              <th className="py-3 px-4 font-bold text-[10px] text-[#6E756F] uppercase tracking-wider whitespace-nowrap">
                PRICE
              </th>
              <th className="py-3 px-4 font-bold text-[10px] text-[#6E756F] uppercase tracking-wider whitespace-nowrap">
                STATUS
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E2DC]">
            {recentOrders.length === 0 ? (
              <tr>
                <td colSpan="5" className="py-8 text-center text-xs text-[#6E756F]">
                  No recent orders yet. New purchases will appear here in real-time.
                </td>
              </tr>
            ) : (
              recentOrders.map((order, idx) => (
              <tr key={idx} className="hover:bg-gray-50/80 transition">
                <td className="py-3.5 px-4 font-bold text-xs text-[#163422] whitespace-nowrap">
                  {order.orderId}
                </td>
                <td className="py-3.5 px-4 font-semibold text-xs text-[#1C1B1B] whitespace-nowrap">
                  {order.customer}
                </td>
                <td className="py-3.5 px-4 text-xs text-[#525B54] italic whitespace-nowrap">
                  {order.species}
                </td>
                <td className="py-3.5 px-4 font-libre font-bold text-xs text-[#163422] whitespace-nowrap">
                  {order.price}
                </td>
                <td className="py-3.5 px-4 whitespace-nowrap">
                  <span className={`inline-block px-3 py-0.5 rounded-full text-[10px] font-bold ${
                    order.status === 'Confirmed'
                      ? 'bg-[#FCECD9] text-[#785832] border border-[#F5D8B6]'
                      : order.status === 'Shipped'
                      ? 'bg-[#EAF5ED] text-[#163422] border border-[#C6E6CE]'
                      : order.status === 'Delivered'
                      ? 'bg-[#C8EBD0] text-[#163422]'
                      : 'bg-gray-100 text-[#6E756F] border border-gray-200'
                  }`}>
                    {order.status}
                  </span>
                </td>
              </tr>
            )))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default RecentOrdersActivity

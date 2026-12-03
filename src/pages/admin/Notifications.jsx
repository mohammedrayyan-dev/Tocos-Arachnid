import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import AdminSidebar from '../../components/admin/AdminSidebar'
import { Bell, AlertTriangle, ShoppingCart, CheckCheck, Trash2, Check, UserPlus, RefreshCw, Copy, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { filterActiveOrders, filterActiveProducts } from '../../lib/deletionSync'

const STORAGE_KEY_READ_NOTIFS = 'tocos_admin_read_notifs'
const STORAGE_KEY_DISMISSED_NOTIFS = 'tocos_admin_dismissed_notifs'

const getSavedReadIds = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_READ_NOTIFS)
    return raw ? JSON.parse(raw).map(String) : []
  } catch (e) {
    return []
  }
}

const getSavedDismissedIds = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_DISMISSED_NOTIFS)
    return raw ? JSON.parse(raw).map(String) : []
  } catch (e) {
    return []
  }
}

const Notifications = () => {
  const navigate = useNavigate()
  const [filter, setFilter] = useState('All')
  const [loading, setLoading] = useState(true)
  const [notifications, setNotifications] = useState([])
  const [readIds, setReadIds] = useState(getSavedReadIds)
  const [dismissedIds, setDismissedIds] = useState(getSavedDismissedIds)

  useEffect(() => {
    fetchRealNotifications()

    const channel = supabase
      .channel('admin-notifs-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => fetchRealNotifications())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => fetchRealNotifications())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => fetchRealNotifications())
      .subscribe()

    const handleSync = () => {
      setReadIds(getSavedReadIds())
      setDismissedIds(getSavedDismissedIds())
      fetchRealNotifications()
    }
    window.addEventListener('tocos:data_changed', handleSync)
    window.addEventListener('storage', handleSync)

    return () => {
      supabase.removeChannel(channel)
      window.removeEventListener('tocos:data_changed', handleSync)
      window.removeEventListener('storage', handleSync)
    }
  }, [])

  const fetchRealNotifications = async () => {
    setLoading(true)
    const generatedAlerts = []
    const savedRead = getSavedReadIds()
    const savedDismissed = getSavedDismissedIds()

    try {
      // 1. Fetch Real Orders from Supabase
      let realOrders = []
      try {
        const { data: dbOrders } = await supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(20)
        if (dbOrders && dbOrders.length > 0) realOrders = filterActiveOrders(dbOrders).slice(0, 15)
      } catch (e) {}

      const extractUtr = (str) => {
        if (!str) return ''
        const match = String(str).match(/\b\d{12}\b/)
        return match ? match[0] : ''
      }
      const utrMap = JSON.parse(localStorage.getItem('tocos_order_utrs') || '{}')

      // Convert orders to notifications with live UTR verification
      realOrders.forEach((order) => {
        const id = `order_${order.id}`
        if (savedDismissed.includes(String(id))) return

        const amount = order.total_amount || order.totalAmount || order.amount || 0
        const customer = order.shipping_name || order.recipient || order.customer || 'Valued Customer'
        const dateStr = order.created_at ? new Date(order.created_at).toLocaleString('en-IN', { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' }) : 'Recently'
        
        const displayId = order.order_number 
          ? `#TOC-${String(order.order_number).padStart(4, '0')}`
          : `#TOC-${String(order.id).replace(/^#/, '').slice(0, 6).toUpperCase()}`

        const orderUtr = utrMap[order.id] || (order.order_number ? utrMap[String(order.order_number)] : '') || order.utr_number || order.utrNumber || order.utr || extractUtr(order.payment_method) || extractUtr(order.shipping_landmark) || ''

        const hasUtr = Boolean(orderUtr)
        let alertTitle = `New Order Placed: ${displayId}`
        let alertDesc = `${customer} placed an order totaling ₹ ${Number(amount).toLocaleString('en-IN')}. Status: ${order.status || 'Pending'}.`

        if (hasUtr) {
          alertTitle = `New Order & UPI Payment: ${displayId}`
          alertDesc = `${customer} placed an order totaling ₹ ${Number(amount).toLocaleString('en-IN')}. Submitted UPI Transaction ID: ${orderUtr}. Awaiting concierge verification.`
        }

        generatedAlerts.push({
          id: String(id),
          title: alertTitle,
          description: alertDesc,
          type: 'order',
          time: dateStr,
          rawTimestamp: order.created_at ? new Date(order.created_at).getTime() : Date.now(),
          unread: !savedRead.includes(String(id)),
          Icon: ShoppingCart,
          iconBg: 'bg-[#EAF5ED] text-[#163422]',
          utr: orderUtr,
          orderId: displayId
        })
      })

      // 2. Fetch Real Low Stock Products from Supabase
      let lowStockProducts = []
      try {
        const { data: dbProducts } = await supabase.from('products').select('id, name, stock').lte('stock', 5).limit(20)
        if (dbProducts && Array.isArray(dbProducts)) {
          lowStockProducts = filterActiveProducts(dbProducts).slice(0, 10)
        }
      } catch (e) {}

      lowStockProducts.forEach((prod) => {
        const id = `stock_${prod.id}`
        if (savedDismissed.includes(String(id))) return

        const stockCount = prod.stock ?? 2
        generatedAlerts.push({
          id: String(id),
          title: `Low Stock Warning: ${prod.name}`,
          description: `Only ${stockCount} ${stockCount === 1 ? 'unit' : 'units'} remaining in inventory. Consider updating stock in inventory panel.`,
          type: 'stock',
          time: 'Active Alert',
          rawTimestamp: Date.now() - 3600000,
          unread: !savedRead.includes(String(id)),
          Icon: AlertTriangle,
          iconBg: 'bg-[#FCECD9] text-[#785832]'
        })
      })

      // 3. Fetch Real New Registered Customers from Supabase Profiles
      try {
        const { data: dbProfiles } = await supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(3)
        if (dbProfiles && dbProfiles.length > 0) {
          dbProfiles.forEach((prof) => {
            const id = `cust_${prof.id}`
            if (savedDismissed.includes(String(id))) return

            const name = prof.full_name || 'New Member'
            generatedAlerts.push({
              id: String(id),
              title: `New Customer Registration`,
              description: `${name} joined Toco's Arachnid platform.`,
              type: 'system',
              time: prof.created_at ? new Date(prof.created_at).toLocaleDateString('en-IN') : 'Recently',
              rawTimestamp: prof.created_at ? new Date(prof.created_at).getTime() : Date.now() - 7200000,
              unread: !savedRead.includes(String(id)),
              Icon: UserPlus,
              iconBg: 'bg-blue-50 text-blue-700'
            })
          })
        }
      } catch (e) {}

      // 4. Fetch Supabase notifications table & Merge without discarding live alerts
      let dbNotifs = []
      try {
        const { data } = await supabase.from('notifications').select('*').order('created_at', { ascending: false })
        if (data && Array.isArray(data)) dbNotifs = data
      } catch (e) {}

      // Deduplicate DB notifications + Live alerts by ID
      const notifsMap = new Map()

      // First insert generated live alerts
      generatedAlerts.forEach(a => {
        notifsMap.set(String(a.id), a)
      })

      // Merge DB notifications
      dbNotifs.forEach(n => {
        const strId = String(n.id)
        if (savedDismissed.includes(strId)) return

        let IconComp = ShoppingCart
        let iconBgColor = 'bg-[#EAF5ED] text-[#163422]'
        if (n.type === 'stock') {
          IconComp = AlertTriangle
          iconBgColor = 'bg-[#FCECD9] text-[#785832]'
        } else if (n.type === 'system') {
          IconComp = UserPlus
          iconBgColor = 'bg-blue-50 text-blue-700'
        }

        notifsMap.set(strId, {
          id: strId,
          title: n.title,
          description: n.description,
          type: n.type || 'system',
          time: n.created_at ? new Date(n.created_at).toLocaleString('en-IN', { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' }) : 'Recently',
          rawTimestamp: n.created_at ? new Date(n.created_at).getTime() : Date.now(),
          unread: n.is_read !== undefined ? !n.is_read : !savedRead.includes(strId),
          Icon: IconComp,
          iconBg: iconBgColor
        })
      })

      const combinedNotifs = Array.from(notifsMap.values()).filter(n => !savedDismissed.includes(String(n.id)))
      const finalNotifs = combinedNotifs.map(n => ({
        ...n,
        unread: savedRead.includes(String(n.id)) ? false : n.unread
      }))

      finalNotifs.sort((a, b) => b.rawTimestamp - a.rawTimestamp)
      setNotifications(finalNotifs)
      setReadIds(savedRead)
      setDismissedIds(savedDismissed)
    } catch (e) {
      console.error('Error loading real notifications:', e)
    } finally {
      setLoading(false)
    }
  }

  // Mark single notification as read & sync to Supabase + local persistence
  const handleMarkAsRead = async (notifId) => {
    const strId = String(notifId)
    const currentRead = getSavedReadIds()
    if (!currentRead.includes(strId)) {
      currentRead.push(strId)
      localStorage.setItem(STORAGE_KEY_READ_NOTIFS, JSON.stringify(currentRead))
    }
    setReadIds([...currentRead])
    setNotifications(prev => prev.map(n => String(n.id) === strId ? { ...n, unread: false } : n))
    toast.success('Notification marked as read')

    // Broadcast sync event to AdminSidebar and cross-tab listeners
    window.dispatchEvent(new CustomEvent('tocos:data_changed'))
    window.dispatchEvent(new Event('storage'))

    try {
      await supabase.from('notifications').update({ is_read: true }).eq('id', notifId)
    } catch (e) {}
  }

  // Mark all as read & sync to Supabase + local persistence
  const handleMarkAllRead = async () => {
    const currentRead = getSavedReadIds()
    notifications.forEach(n => {
      const strId = String(n.id)
      if (!currentRead.includes(strId)) currentRead.push(strId)
    })
    localStorage.setItem(STORAGE_KEY_READ_NOTIFS, JSON.stringify(currentRead))
    setReadIds([...currentRead])
    setNotifications(prev => prev.map(n => ({ ...n, unread: false })))
    toast.success('All notifications marked as read')

    // Broadcast sync event to AdminSidebar and cross-tab listeners
    window.dispatchEvent(new CustomEvent('tocos:data_changed'))
    window.dispatchEvent(new Event('storage'))

    try {
      await supabase.from('notifications').update({ is_read: true }).neq('id', '0')
    } catch (e) {}
  }

  // Clear single notification & sync to Supabase + local persistence
  const handleDismissOne = async (notifId) => {
    const strId = String(notifId)
    const currentDismissed = getSavedDismissedIds()
    if (!currentDismissed.includes(strId)) {
      currentDismissed.push(strId)
      localStorage.setItem(STORAGE_KEY_DISMISSED_NOTIFS, JSON.stringify(currentDismissed))
    }
    setDismissedIds([...currentDismissed])

    // Also mark as read in storage so sidebar badge decreases
    const currentRead = getSavedReadIds()
    if (!currentRead.includes(strId)) {
      currentRead.push(strId)
      localStorage.setItem(STORAGE_KEY_READ_NOTIFS, JSON.stringify(currentRead))
    }
    setReadIds([...currentRead])

    setNotifications(prev => prev.filter(n => String(n.id) !== strId))
    toast.info('Notification dismissed')

    // Broadcast sync event to AdminSidebar and cross-tab listeners
    window.dispatchEvent(new CustomEvent('tocos:data_changed'))
    window.dispatchEvent(new Event('storage'))

    try {
      await supabase.from('notifications').delete().eq('id', notifId)
    } catch (e) {}
  }

  // Clear all & sync to Supabase + local persistence
  const handleClearAll = async () => {
    const currentDismissed = getSavedDismissedIds()
    const currentRead = getSavedReadIds()

    notifications.forEach(n => {
      const strId = String(n.id)
      if (!currentDismissed.includes(strId)) currentDismissed.push(strId)
      if (!currentRead.includes(strId)) currentRead.push(strId)
    })

    localStorage.setItem(STORAGE_KEY_DISMISSED_NOTIFS, JSON.stringify(currentDismissed))
    localStorage.setItem(STORAGE_KEY_READ_NOTIFS, JSON.stringify(currentRead))
    setDismissedIds([...currentDismissed])
    setReadIds([...currentRead])
    setNotifications([])
    toast.info('Cleared all notifications')

    // Broadcast sync event to AdminSidebar and cross-tab listeners
    window.dispatchEvent(new CustomEvent('tocos:data_changed'))
    window.dispatchEvent(new Event('storage'))

    try {
      await supabase.from('notifications').delete().neq('id', '0')
    } catch (e) {}
  }

  const filteredNotifications = notifications.filter(n => {
    if (filter === 'All') return true
    if (filter === 'Unread') return n.unread
    if (filter === 'Stock Alerts') return n.type === 'stock'
    if (filter === 'Orders') return n.type === 'order'
    return true
  })

  const unreadCount = notifications.filter(n => n.unread).length

  return (
    <div className="flex flex-row w-full min-h-screen bg-[#FCF9F8]">
      <AdminSidebar currentPage="Notifications" />

      <div className="ml-0 lg:ml-64 flex-1 p-4 sm:p-6 lg:p-10 pt-24 sm:pt-28 lg:pt-10 bg-[#FCF9F8] w-full min-w-0 font-hanken">
        
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8 pb-6 border-b border-[#E5E2DC]">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-libre font-bold text-[#163422] tracking-tight">
                Notifications & Alerts
              </h1>
              {unreadCount > 0 && (
                <span className="bg-[#163422] text-white text-xs font-hanken font-bold px-3 py-1 rounded-full shadow-2xs whitespace-nowrap shrink-0">
                  {unreadCount} Unread
                </span>
              )}
            </div>
            <p className="font-hanken text-xs font-semibold text-[#525B54] mt-1.5">
              Live Stock Warnings, Real Customer Order Logs & Member Activity
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <button
              onClick={fetchRealNotifications}
              className="px-3.5 py-2 bg-white border border-[#E5E2DC] text-[#1C1B1B] rounded-md font-hanken text-xs font-bold flex items-center gap-2 cursor-pointer shadow-2xs hover:bg-gray-50 transition focus:outline-none"
              title="Refresh live data"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#163422] ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              onClick={handleMarkAllRead}
              className="px-3.5 py-2 bg-white border border-[#E5E2DC] text-[#1C1B1B] rounded-md font-hanken text-xs font-bold flex items-center gap-2 cursor-pointer shadow-2xs hover:bg-gray-50 transition focus:outline-none"
            >
              <CheckCheck className="w-4 h-4 text-[#163422]" />
              <span>Mark All Read</span>
            </button>

            <button
              onClick={handleClearAll}
              className="px-3.5 py-2 bg-white border border-[#E5E2DC] text-[#991B1B] rounded-md font-hanken text-xs font-bold flex items-center gap-2 cursor-pointer shadow-2xs hover:bg-red-50 transition focus:outline-none"
            >
              <Trash2 className="w-3.5 h-3.5 text-[#991B1B]" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        {/* Filter Controls Bar */}
        <div className="flex items-center gap-2 mb-6 font-hanken text-xs overflow-x-auto pb-1">
          {['All', 'Unread', 'Stock Alerts', 'Orders'].map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className={`px-4 py-2 rounded-md transition cursor-pointer whitespace-nowrap focus:outline-none outline-none select-none ${
                filter === tab
                  ? 'bg-[#163422] text-white font-bold shadow-2xs'
                  : 'text-[#525B54] hover:text-[#163422] font-semibold hover:bg-white border border-transparent hover:border-[#E5E2DC]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Notifications List Stack */}
        <div className="space-y-4 font-hanken">
          {loading ? (
            <div className="bg-white border border-[#E5E2DC] rounded-xl p-12 text-center text-[#6E756F]">
              <RefreshCw className="w-6 h-6 animate-spin text-[#163422] mx-auto mb-2" />
              <p className="font-bold text-sm text-[#1C1B1B]">Syncing real-time notifications...</p>
            </div>
          ) : filteredNotifications.length === 0 ? (
            <div className="bg-white border border-[#E5E2DC] rounded-xl p-12 text-center text-[#6E756F]">
              <Bell className="w-8 h-8 text-[#9DA39E] mx-auto mb-2" />
              <p className="font-bold text-sm text-[#1C1B1B]">No notifications found</p>
              <p className="text-xs mt-0.5">All caught up! New orders and stock alerts will automatically appear here.</p>
            </div>
          ) : (
            filteredNotifications.map((notif) => {
              const Icon = notif.Icon
              return (
                <div 
                  key={notif.id}
                  className={`bg-white border rounded-xl p-4 sm:p-5 shadow-2xs transition flex flex-col sm:flex-row items-start justify-between gap-4 ${
                    notif.unread ? 'border-[#163422] bg-[#EAF5ED]/30' : 'border-[#E5E2DC]'
                  }`}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${notif.iconBg}`}>
                      <Icon className="w-5 h-5" />
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <h3 className="font-bold text-sm text-[#163422]">
                          {notif.title}
                        </h3>
                        {notif.utr && (
                          <span className="bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A] text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded shadow-2xs">
                            UTR: {notif.utr}
                          </span>
                        )}
                        {notif.unread && (
                          <span className="bg-[#163422] text-white text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full">
                            NEW
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#525B54] leading-relaxed">
                        {notif.description}
                      </p>
                      <span className="text-[10px] text-[#6E756F] mt-2 block font-medium">
                        {notif.time}
                      </span>
                    </div>
                  </div>

                  {/* Actions Right Side */}
                  <div className="flex flex-wrap items-center gap-2 self-end sm:self-center shrink-0 pt-2 sm:pt-0 border-t sm:border-0 border-gray-100 w-full sm:w-auto justify-end">
                    {notif.type === 'order' && (
                      <button
                        onClick={() => navigate('/admin/orders')}
                        className="px-3 py-1.5 bg-[#163422] hover:bg-[#0D2316] text-white rounded-md font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-2xs"
                        title="View & verify this order in Orders page"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Verify Order</span>
                      </button>
                    )}

                    {notif.utr && (
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(notif.utr)
                          toast.success(`Copied UPI UTR ${notif.utr} to clipboard!`)
                        }}
                        className="px-2.5 py-1.5 bg-white border border-[#C2C8C0] text-[#163422] hover:bg-gray-50 rounded-md font-bold text-xs flex items-center gap-1 transition cursor-pointer shadow-2xs"
                        title="Copy UTR ID"
                      >
                        <Copy className="w-3 h-3 text-[#163422]" />
                        <span>Copy UTR</span>
                      </button>
                    )}

                    {notif.unread ? (
                      <button
                        onClick={() => handleMarkAsRead(notif.id)}
                        className="px-3 py-1.5 bg-white border border-[#163422] text-[#163422] hover:bg-[#163422] hover:text-white rounded-md font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-2xs"
                        title="Mark this notification as read"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Mark as Read</span>
                      </button>
                    ) : (
                      <span className="text-[11px] font-semibold text-[#6E756F] px-2 py-1 bg-gray-100 rounded-md">
                        Read
                      </span>
                    )}

                    <button
                      onClick={() => handleDismissOne(notif.id)}
                      className="p-1.5 text-[#6E756F] hover:text-[#991B1B] hover:bg-red-50 rounded-md transition cursor-pointer"
                      title="Dismiss notification"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}

export default Notifications

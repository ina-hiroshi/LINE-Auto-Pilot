import { Route } from 'react-router-dom'
import Dashboard from './pages/Dashboard'
import LineSettings from './pages/LineSettings'
import AutoResponses from './pages/AutoResponses'
import Customers from './pages/Customers'
import CustomerDetailPage from './features/customers/pages/CustomerDetailPage'
import MessageCampaigns from './pages/MessageCampaigns'
import MessageCampaignDetail from './features/messaging/pages/MessageCampaignDetail'
import MembershipCard from './pages/MembershipCard'
import RichMenu from './pages/RichMenu'
import BookingSettings from './pages/BookingSettings'
import WebQuestionsPage from './pages/WebQuestionsPage'
import Reservations from './pages/Reservations'

// 通常版と体験版で店舗の画面を共有する。運営者専用の画面は App 側にだけ置く。
export function storeRoutes() {
  return (
    <>
      <Route path="/" element={<Dashboard />} />
      <Route path="/reservations" element={<Reservations />} />
      <Route path="/line-settings" element={<LineSettings />} />
      <Route path="/auto-responses" element={<AutoResponses />} />
      <Route path="/customers" element={<Customers />} />
      <Route path="/customers/:customerId" element={<CustomerDetailPage />} />
      <Route path="/message-campaigns" element={<MessageCampaigns />} />
      <Route path="/message-campaigns/:campaignId" element={<MessageCampaignDetail />} />
      <Route path="/membership-card" element={<MembershipCard />} />
      <Route path="/rich-menu" element={<RichMenu />} />
      <Route path="/booking-settings" element={<BookingSettings />} />
      <Route path="/web-questions" element={<WebQuestionsPage />} />
    </>
  )
}

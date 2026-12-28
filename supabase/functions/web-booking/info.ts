export function publicInfo(store: Record<string, unknown>, resources: {
  menuList: unknown[]
  staffList: unknown[]
  specialDates: unknown[]
}) {
  return {
    store: {
      id: store.id,
      name: store.name,
      liff_template_id: store.liff_template_id,
      liff_theme_color: store.liff_theme_color,
      liff_logo_url: store.liff_logo_url,
      liff_logo_layout: store.liff_logo_layout,
      booking_system_type: store.booking_system_type,
      slot_interval_minutes: store.slot_interval_minutes,
      capacity_per_slot: store.capacity_per_slot,
      max_booking_days: store.max_booking_days,
      business_hours: store.business_hours,
      booking_enable_party_size: store.booking_enable_party_size,
      booking_enable_staff: store.booking_enable_staff,
      booking_enable_menu: store.booking_enable_menu,
    },
    menus: store.booking_enable_menu === true ? resources.menuList : [],
    staff: store.booking_enable_staff === true ? resources.staffList : [],
    specialDates: resources.specialDates,
  }
}

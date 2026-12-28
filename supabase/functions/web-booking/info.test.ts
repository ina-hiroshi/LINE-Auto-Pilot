import { publicInfo } from './info.ts'
Deno.test('公開情報だけを返す', () => {
  const result = publicInfo({id:'a',name:'店',owner_id:'private',liff_template_id:'dark',liff_logo_url:'x',liff_logo_layout:'center',liff_theme_color:'#123456',business_hours:{},max_booking_days:14,booking_enable_menu:true,booking_enable_staff:true,slot_interval_minutes:30}, {menuList:[1],staffList:[2],specialDates:[3]}) as Record<string, unknown>
  const store = result.store as Record<string, unknown>
  if ('owner_id' in store || store.id !== 'a' || store.name !== '店' || store.liff_theme_color !== '#123456' || store.liff_logo_layout !== 'center' || store.liff_template_id !== 'dark' || store.liff_logo_url !== 'x' || !store.booking_enable_menu || !store.booking_enable_staff || store.max_booking_days !== 14 || store.slot_interval_minutes !== 30 || !store.business_hours) throw Error('store')
  if (JSON.stringify([result.menus,result.staff,result.specialDates]) !== '[[1],[2],[3]]') throw Error('resources')
})

Deno.test('無効なメニューとスタッフは非公開', () => {
  const resources = {menuList:[1],staffList:[2],specialDates:[3]}
  const result = publicInfo({booking_enable_menu:false,booking_enable_staff:false},resources)
  const enabled = publicInfo({booking_enable_menu:true,booking_enable_staff:false},resources)
  if (JSON.stringify([result.menus,result.staff,enabled.menus,enabled.staff]) !== '[[],[],[1],[]]') throw Error('disabled')
})

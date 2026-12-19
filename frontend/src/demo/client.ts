import { DB, invokeDemo, USER } from './data'
type Row = Record<string, unknown>
type Result = { data: unknown; error: null; count?: number }

const UPLOADS = new Map<string, string>()
let seq = 1000
const newId = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`

class Query implements PromiseLike<Result> {
  private filters: ((r: Row) => boolean)[] = []
  private mode: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select'
  private payload: Row | Row[] | null = null
  private singleMode: 'one' | 'maybe' | null = null
  private orderBy: { col: string; asc: boolean } | null = null
  private conflict = ['id']
  private offset = 0
  private limitN: number | null = null
  private returning = false
  private table: string
  constructor(table: string) { this.table = table }

  select() { if (this.mode !== 'select') this.returning = true; return this }
  insert(v: Row | Row[]) { this.mode = 'insert'; this.payload = v; return this }
  update(v: Row) { this.mode = 'update'; this.payload = v; return this }
  upsert(v: Row | Row[], options?: { onConflict?: string }) {
    this.mode = 'upsert'
    this.payload = v
    if (options?.onConflict) this.conflict = options.onConflict.split(',').map(key => key.trim())
    return this
  }
  delete() { this.mode = 'delete'; return this }
  eq(c: string, v: unknown) { this.filters.push((r) => r[c] === v); return this }
  neq(c: string, v: unknown) { this.filters.push((r) => r[c] !== v); return this }
  in(c: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[c])); return this }
  gte(c: string, v: string) { this.filters.push((r) => String(r[c]) >= v); return this }
  lte(c: string, v: string) { this.filters.push((r) => String(r[c]) <= v); return this }
  gt(c: string, v: string) { this.filters.push((r) => String(r[c]) > v); return this }
  lt(c: string, v: string) { this.filters.push((r) => String(r[c]) < v); return this }
  is(c: string, value: unknown) { return this.eq(c, value) }
  not(c: string, op: string, value: unknown) {
    if (op === 'is' && value === null) this.filters.push(r => r[c] != null)
    return this
  }
  or() { return this }
  ilike() { return this }
  filter() { return this }
  match(m: Row) { for (const [k, v] of Object.entries(m)) this.eq(k, v); return this }
  order(col: string, o?: { ascending?: boolean }) { this.orderBy = { col, asc: o?.ascending !== false }; return this }
  limit(n: number) { this.limitN = n; return this }
  range(start: number, end: number) { this.offset = start; return this.limit(end - start + 1) }
  returns() { return this }
  abortSignal() { return this }
  maybeSingle() { this.singleMode = 'maybe'; return this }
  single() { this.singleMode = 'one'; return this }

  private rows(): Row[] {
    return (DB[this.table] ??= [])
  }

  private run(): Result {
    const all = this.rows()
    const match = (r: Row) => this.filters.every((f) => f(r))
    let out: Row[]
    if (this.mode === 'insert' || this.mode === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload!]
      out = items.map(item => {
        const existing = this.mode === 'upsert' && all.find(row =>
          this.conflict.every(key => item[key] != null && row[key] === item[key]))
        if (existing) return Object.assign(existing, item)
        const row = { id: newId(), created_at: new Date().toISOString(), ...item }
        all.push(row)
        return row
      })
    } else if (this.mode === 'update') {
      out = all.filter(match)
      for (const r of out) Object.assign(r, this.payload)
    } else if (this.mode === 'delete') {
      out = all.filter(match)
      DB[this.table] = all.filter((r) => !match(r))
    } else {
      out = all.filter(match)
    }
    if (this.mode !== 'select') notify(this.table)
    out = structuredClone(out)
    if (this.orderBy) {
      const { col, asc } = this.orderBy
      out = [...out].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (asc ? 1 : -1))
    }
    if (this.limitN != null) out = out.slice(this.offset, this.offset + this.limitN)
    if (this.mode !== 'select' && !this.returning && !this.singleMode) return { data: null, error: null }
    if (this.singleMode) return { data: out[0] ?? null, error: null }
    return { data: out, error: null, count: out.length }
  }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, ng?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return Promise.resolve(this.run()).then(ok, ng)
  }
}

const listeners = new Map<object, { table: string; refresh: () => void }>()
function notify(table: string) {
  for (const listener of listeners.values()) if (listener.table === table) listener.refresh()
}
function channel() {
  const subscription = {
    on(_event: string, options: { table: string }, refresh: () => void) {
      listeners.set(subscription, { table: options.table, refresh })
      return subscription
    },
    subscribe: () => subscription,
    send: async () => 'ok',
    unsubscribe: () => listeners.delete(subscription),
  }
  return subscription
}

const session = { access_token: 'demo', user: USER }
const unsupported = { data: null, error: new Error('この操作は体験版では利用できません。') }
export const supabase = {
  from: (table: string) => new Query(table),
  rpc: async (name: string) => {
    if (name === 'get_store_plan' || name === 'my_effective_plan') return { data: 'pro', error: null }
    if (name === 'mark_tutorial_seen' || name === 'my_ec_link') return { data: null, error: null }
    return unsupported
  },
  channel,
  removeChannel: async (sub: object) => listeners.delete(sub),
  auth: {
    getUser: async () => ({ data: { user: USER }, error: null }),
    getSession: async () => ({ data: { session }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => unsupported,
    updateUser: async () => unsupported,
    refreshSession: async () => ({ data: { session }, error: null }),
  },
  functions: {
    invoke: async (name: string, opts?: { body?: Row }) => {
      const data = invokeDemo(name, opts?.body ?? {})
      if (name === 'send-line-message') notify('customer_logs')
      return data === null ? unsupported : { data: structuredClone(data), error: null }
    },
  },
  storage: {
    from: () => ({
      getPublicUrl: (path: string) => ({ data: { publicUrl: UPLOADS.get(path) ?? '' } }),
      upload: async (path: string, file: Blob) => {
        UPLOADS.set(path, URL.createObjectURL(file))
        return { data: { path }, error: null }
      },
      remove: async () => ({ data: [], error: null }),
      list: async () => ({ data: [], error: null }),
    }),
  },
}

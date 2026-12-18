import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router'
import { INIT } from '@/ui/init'
import { STATE } from '@/stores/state'
import { CONFIG } from '@/domain/config'

// A7 · PageName 以 CONFIG.PAGES 为唯一来源派生，消除 router 与 config 的重复定义
export type PageName = (typeof CONFIG.PAGES)[number]

const routes = [
  { path: '/', redirect: '/today' },
  ...CONFIG.PAGES.map((page) => ({ path: `/${page}`, component: { render: () => null }, meta: { page } })),
  { path: '/:pathMatch(.*)*', redirect: '/today' }
]

// DR1 用 history（托管侧需 SPA 回退）；DR2 单文件走 file://，只能用 hash
const history = import.meta.env.MODE === 'single' ? createWebHashHistory() : createWebHistory()

export const router = createRouter({ history, routes })

// R2 · 收敛为「同一 page 不重复渲染」：setPage 不再触发路由，无需递归守卫
let lastPage: PageName | '' = ''

router.afterEach((to) => {
  if (!STATE.db) return // boot 尚未跑完，首屏由 boot 的 initialPage 决定
  const page = (to.meta.page as PageName) || 'today'
  if (page === lastPage) return
  lastPage = page
  INIT.setPage(page)
})

// A5/R2 · 唯一跳转入口；返回 Promise 以便调用方在导航与渲染完成后继续（如滚动定位）
export function goPage(page: PageName): Promise<void> {
  if (router.currentRoute.value.path === `/${page}`) return Promise.resolve()
  return router.push(`/${page}`).then(() => undefined)
}

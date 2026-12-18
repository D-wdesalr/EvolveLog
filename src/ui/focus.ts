// FOCUS · 弹层焦点陷阱：打开时记住触发元素、Tab 在弹层内首尾循环、关闭时把焦点还回去。
// 只接管 Tab；Esc 仍由各弹层自己的 keydown 绑定处理（init.ts 已有 4 处，这里不重复绑）。
// 不依赖任何业务模块，作为叶子模块供 render 层调用，避免引入新的循环依赖。

const MODAL_ROOTS = '#modalRoot, #settingsRoot, #onboardingRoot, #themeRoot'

let previousFocus: HTMLElement | null = null
let lastFocused: HTMLElement | null = null
let trapRoot: HTMLElement | null = null
let trapHandler: ((event: KeyboardEvent) => void) | null = null

var FOCUSABLE = 'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'

// 记录最近一次落在「弹层之外」的真实焦点元素。弹层打开前，触发按钮常被 seal 等重渲染
// 替换掉，document.activeElement 已掉到 body，此时用 lastFocused 兜底还原触发元素。
document.addEventListener('focusin', function (event) {
  var target = event.target as HTMLElement
  if (!target || target === document.body) return
  if (target.closest && target.closest(MODAL_ROOTS)) return
  lastFocused = target
})

function focusableItems(root: HTMLElement): HTMLElement[] {
  var nodes = root.querySelectorAll(FOCUSABLE)
  var list: HTMLElement[] = []
  nodes.forEach(function (node) {
    // 跳过 display:none / visibility:hidden 等不可见元素，避免它占据首尾导致循环失效
    if (!(node as HTMLElement).offsetParent) return
    list.push(node as HTMLElement)
  })
  return list
}

export function trapFocus(root: HTMLElement): void {
  if (!root) return
  // 同一弹层重复渲染（如建议卡接受后重绘）不重新记录焦点，否则 previousFocus 会被
  // 记成弹层内的按钮，关闭后还不回触发元素
  if (trapRoot === root) return
  releaseFocus()
  // 触发按钮若在打开前被重渲染替换，activeElement 已是 body；用 lastFocused 兜底
  var active = (document.activeElement as HTMLElement) || null
  previousFocus = active && active !== document.body ? active : lastFocused
  trapRoot = root
  trapHandler = function (event: KeyboardEvent) {
    if (event.key !== 'Tab') return
    var items = focusableItems(root)
    if (!items.length) {
      event.preventDefault()
      return
    }
    var first = items[0]
    var last = items[items.length - 1]
    var active = document.activeElement as HTMLElement | null
    if (event.shiftKey) {
      if (!active || active === first || !root.contains(active)) {
        event.preventDefault()
        last.focus()
      }
    } else {
      if (active === last) {
        event.preventDefault()
        first.focus()
      }
    }
  }
  document.addEventListener('keydown', trapHandler)
}

export function releaseFocus(): void {
  if (trapHandler) {
    document.removeEventListener('keydown', trapHandler)
    trapHandler = null
  }
  trapRoot = null
  var target = previousFocus
  previousFocus = null
  if (target && document.body.contains(target)) {
    try {
      target.focus()
    } catch (error) {
      // 触发元素可能已被移除（如清空数据后），忽略即可
    }
  }
}

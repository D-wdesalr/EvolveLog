// 唯一 DOM 取值出口：A6 收窄为泛型，调用处按真实元素类型取，不再一律 any
export function el<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null
}

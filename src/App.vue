<template>
  <div class="app-root">
<header class="topbar">
      <div class="topbar__inner">
        <div class="brand" aria-label="Evolve Log 日迹">
          <span class="brand__en">Evolve Log</span>
          <span class="brand__cn">日迹</span>
        </div>

        <nav class="nav" aria-label="主导航">
          <button class="nav__item is-active" type="button" data-page="today" aria-current="page">今天</button>
          <button class="nav__item" type="button" data-page="stream">日志流</button>
          <button class="nav__item" type="button" data-page="weekly">周回顾</button>
          <button class="nav__item" type="button" data-page="graph">TDS 图</button>
          <button class="nav__item" type="button" data-page="settings">设置</button>
        </nav>

        <button class="theme-button" id="themeButton" type="button"
                title="换一套色调" aria-label="当前色调：暖阳">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"
               stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3a9 9 0 1 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h4a5 5 0 0 0 0-10h-4Z"></path>
            <circle cx="7.5" cy="10" r="1"></circle>
            <circle cx="9.5" cy="6.5" r="1"></circle>
            <circle cx="14" cy="7" r="1"></circle>
          </svg>
          <span id="themeName">暖阳</span>
        </button>
      </div>
    </header>

<main class="content">
<div class="notice" id="systemNotice" role="status" aria-live="polite" hidden></div>
      <div class="sample-banner" id="sampleBanner" role="status" hidden>
        <span>示例数据</span>
        <span class="sample-banner__dot" aria-hidden="true">·</span>
        <button class="sample-banner__button" type="button" data-action="sample-clear">一键清除</button>
      </div>
      <TodayView />
      <StreamView />
      <WeeklyView />
      <TdView />
      <SettingsView />
    </main>

    <div id="modalRoot"></div>
    <div id="settingsRoot"></div>
    <div id="onboardingRoot"></div>
    <div id="themeRoot"></div>
  </div>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { router } from '@/router'
import { boot } from '@/ui/init'
import TodayView from '@/views/TodayView.vue'
import StreamView from '@/views/StreamView.vue'
import WeeklyView from '@/views/WeeklyView.vue'
import TdView from '@/views/TdView.vue'
import SettingsView from '@/views/SettingsView.vue'

onMounted(() => {
  const page = router.currentRoute.value.meta.page as string | undefined
  boot(page)
})
</script>

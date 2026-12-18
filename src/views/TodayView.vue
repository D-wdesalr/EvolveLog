<template>
  <section class="page is-active" data-page="today" aria-labelledby="todayTitle">
          <header class="page-head">
            <div>
              <p class="page-head__eyebrow">A log, not a verdict</p>
              <h1 class="page-head__title" id="todayTitle">今天</h1>
              <p class="page-head__sub" id="todayDate"></p>
            </div>
            <div class="page-head__side" id="todaySide"></div>
          </header>

          <div class="today-shell">
            <div id="reminderRegion" hidden></div>

            <div class="card composer">
              <input class="composer__input" id="entryInput" type="text" autocomplete="off"
                     placeholder="今天干了什么？一句话，20 字以内" aria-label="今天干了什么"><!-- 由 RENDER.inputMeta 覆盖；改上限只改 CONFIG.MAX_ENTRY -->
              <p class="composer__warn" id="entryWarn" role="status" aria-live="polite" hidden>到 20 字了</p><!-- 由 RENDER.inputMeta 覆盖；改上限只改 CONFIG.MAX_ENTRY -->
              <div class="composer__row">
                <button class="main-toggle" id="mainToggle" type="button" aria-pressed="false">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
                       stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M5 21V4"></path>
                    <path d="M5 4h11l-1.6 4L16 12H5"></path>
                  </svg>
                  <span>主线</span>
                </button>
                <span class="composer__hint">一天可以记很多条，标一条当主线就行</span>
              </div>
              <div class="composer__foot">
                <span class="composer__count num" id="entryCount">0 / 20 字</span><!-- 由 RENDER.inputMeta 覆盖；改上限只改 CONFIG.MAX_ENTRY -->
                <button class="button-primary" id="saveButton" type="button">记下</button>
              </div>
            </div>

            <div id="entriesRegion"></div>
            <section class="card panel" id="scoreRegion" aria-label="今天的分数与归因"></section>
            <div id="blankRegion"></div>
            <div class="seal-zone" id="sealRegion"></div>
            <div id="adviceEntryRegion" hidden></div>
          </div>
        </section>
</template>

<script setup lang="ts">
// today 页的静态骨架；动态区域由 @/ui/render 按现有模块渲染
</script>

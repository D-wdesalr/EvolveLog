<template>
  <section class="page is-active" data-page="today" aria-labelledby="todayDate">
    <header class="today__head">
      <div>
        <h1 class="today__date" id="todayDate"></h1>
        <p class="today__meta" id="todayMeta"></p>
      </div>
      <div class="today__side" id="todaySide"></div>
    </header>

    <div class="today__grid">
      <div class="today__main">
        <div class="card entry-card">
          <input class="entry-input" id="entryInput" type="text" autocomplete="off"
                 placeholder="今天干了什么？一句话，20 字以内" aria-label="今天干了什么"><!-- 由 RENDER.inputMeta 覆盖；改上限只改 CONFIG.MAX_ENTRY -->
          <p class="entry-warn" id="entryWarn" role="status" aria-live="polite" hidden>到 20 字了</p>
          <div class="entry-foot">
            <span class="entry-count num" id="entryCount">0 / 20 字</span><!-- 由 RENDER.inputMeta 覆盖；改上限只改 CONFIG.MAX_ENTRY -->
            <button class="btn-dark" id="saveButton" type="button">记下</button>
          </div>
        </div>

        <div id="entriesRegion"></div>
        <div id="blankRegion" hidden></div>
        <section id="scoreRegion" aria-label="今天的分数与归因"></section>
        <div id="sealRegion"></div>
        <div id="adviceEntryRegion" hidden></div>
        <div id="recentRegion"></div>
      </div>

      <aside class="today__side-col">
        <div id="reminderRegion" hidden></div>
        <div id="summaryRegion"></div>
      </aside>
    </div>
  </section>
</template>

<script setup lang="ts">
// today 页的静态骨架；动态区域由 @/ui/render 按现有模块渲染
</script>
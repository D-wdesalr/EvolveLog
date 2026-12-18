<template>
  <section class="page" data-page="stream" aria-labelledby="streamTitle">
          <header class="page-head">
            <div>
              <p class="page-head__eyebrow">Events, not debts</p>
              <h1 class="page-head__title" id="streamTitle">日志流</h1>
              <p class="page-head__sub" id="streamSub">按事件留下事实，空白也只是一天的一种样子。</p>
            </div>
          </header>
          <div class="stream-shell">
            <div class="pills stream-filters" id="streamFilters" role="group" aria-label="筛选日志流">
              <button class="pill is-active" type="button" data-action="stream-filter" data-filter="all" aria-pressed="true">全部</button>
              <button class="pill" type="button" data-action="stream-filter" data-filter="low" aria-pressed="false">低分（≤2）</button>
              <button class="pill" type="button" data-action="stream-filter" data-filter="blank" aria-pressed="false">空白</button>
            </div>
            <div class="stream-list" id="streamList"></div>
          </div>
        </section>
</template>

<script setup lang="ts">
// stream 页的静态骨架；动态区域由 @/ui/render 按现有模块渲染
</script>

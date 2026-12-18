<template>
  <section class="page" data-page="graph" aria-labelledby="graphTitle">
    <header class="page-head">
      <div>
        <h1 class="page-head__title" id="graphTitle">TDS 图</h1>
        <p class="page-head__sub">to do 来源图 · 你自己梳理的一棵来源树</p>
      </div>
      <div class="page-head__side">
        <p>目标、领域、待办都由你亲手挂上去</p>
        <p>不算完成率，也不催办</p>
      </div>
    </header>

    <div class="split">
      <div class="split__main">
        <div id="tdsBoard"></div>
        <p class="tds-foot">图是你自己搭的：和日志是两条平行线，写日志不会自动往图上长节点，图也不随日志增删而变动。「已掌握」只是一个标记，不是业绩。</p>
      </div>
      <aside class="split__side">
        <div id="tdsSideHow"></div>
        <div id="tdsSideGap"></div>
      </aside>
    </div>

    <div class="toast" id="graphToast" role="status" aria-live="polite"></div>
  </section>
</template>

<script setup lang="ts">
// graph 页的静态骨架；动态区域由 @/ui/render 按现有模块渲染
</script>
<template>
  <section class="page" data-page="stream" aria-labelledby="streamTitle">
    <header class="page-head">
      <div>
        <h1 class="page-head__title" id="streamTitle">日志流</h1>
        <p class="page-head__sub" id="streamSub">按事件留下事实，空白也只是一天的一种样子。</p>
      </div>
      <div class="page-head__side">
        <p>默认全部收起，点日期那一行展开当天</p>
        <p>一天可以有很多条</p>
      </div>
    </header>

    <div class="split">
      <div class="split__main">
        <div class="stream-bar">
          <div class="pills stream-filters" id="streamFilters" role="group" aria-label="筛选日志流">
            <button class="pill is-active" type="button" data-action="stream-filter" data-filter="all" aria-pressed="true">全部</button>
            <button class="pill" type="button" data-action="stream-filter" data-filter="low" aria-pressed="false">低分（≤2）</button>
            <button class="pill" type="button" data-action="stream-filter" data-filter="blank" aria-pressed="false">空白</button>
          </div>
          <div class="stream-modes" id="streamModes" role="group" aria-label="展开或收起所有日期"></div>
        </div>

        <div class="stream-table">
          <div class="stream-row stream-row--head" aria-hidden="true">
            <span>日期</span>
            <span>干了什么</span>
            <span>标记</span>
            <span>时间</span>
            <span>日分</span>
          </div>
          <div id="streamList"></div>
        </div>
      </div>

      <aside class="split__side">
        <details class="card card--soft side-card">
          <summary class="side-card__head">
            <span class="section-title">怎么读这一页</span>
            <i class="caret" aria-hidden="true"></i>
          </summary>
          <ul class="side-card__body">
            <li>默认是收起的，先只看日期、条数和日分；想看内容，点那一行的日期。</li>
            <li>一行就是一件事，不超过 20 字。</li>
            <li>灰色的「空白」也是记录：那天没写，不等于欠了什么。</li>
            <li>带「来自建议」标记的行，来自前一晚接下的建议。</li>
          </ul>
        </details>
        <div id="streamFacts"></div>
      </aside>
    </div>
  </section>
</template>

<script setup lang="ts">
// stream 页的静态骨架；动态区域由 @/ui/render 按现有模块渲染
</script>
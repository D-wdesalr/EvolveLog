<template>
  <section class="page" data-page="weekly" aria-labelledby="weeklyTitle">
          <header class="page-head">
            <div>
              <p class="page-head__eyebrow">Facts over judgement</p>
              <h1 class="page-head__title" id="weeklyTitle">周回顾</h1>
              <p class="page-head__sub" id="weeklySub">只看已经发生的事实，不生成新的压力。</p>
            </div>
            <div class="page-head__side" id="weeklySide">
              <p>曲线断开的地方，是没写或没打分的那天</p>
              <p>空白不是洞，是数据</p>
            </div>
          </header>
          <div class="weekly-shell">
            <p class="weekly-summary" id="weeklySummary"></p>

            <section class="card weekly-block" aria-labelledby="weeklyChartTitle">
              <div class="weekly-block__head">
                <h2 class="weekly-block__title" id="weeklyChartTitle">日分曲线</h2>
                <span class="weekly-block__note">近 14 天</span>
              </div>
              <div class="weekly-chart" id="weeklyChart"></div>
              <p class="weekly-legend">1 基本没动　3 推进一点　5 很顺 · 没有分数的日子，线就断开</p>
            </section>

            <section class="card weekly-block" aria-labelledby="weeklyDistTitle">
              <div class="weekly-block__head">
                <h2 class="weekly-block__title" id="weeklyDistTitle">分数分布</h2>
                <span class="weekly-block__note" id="weeklyDistNote"></span>
              </div>
              <div id="weeklyDist"></div>
            </section>

            <section class="card weekly-block" aria-labelledby="weeklyMainsTitle">
              <div class="weekly-block__head">
                <h2 class="weekly-block__title" id="weeklyMainsTitle">这周标了主线的事</h2>
                <span class="weekly-block__note" id="weeklyMainsNote"></span>
              </div>
              <div id="weeklyMains"></div>
            </section>

            <section class="card weekly-block" aria-labelledby="weeklyWillTitle">
              <div class="weekly-block__head">
                <h2 class="weekly-block__title" id="weeklyWillTitle">这周还想继续吗</h2>
                <span class="weekly-block__note">每周只问一次</span>
              </div>
              <div class="weekly-will" id="weeklyWill"></div>
              <p class="weekly-will__note" id="weeklyWillNote"></p>
            </section>
          </div>
        </section>
</template>

<script setup lang="ts">
// weekly 页的静态骨架；动态区域由 @/ui/render 按现有模块渲染
</script>

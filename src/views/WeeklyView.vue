<template>
  <section class="page" data-page="weekly" aria-labelledby="weeklyTitle">
    <header class="page-head">
      <div>
        <h1 class="page-head__title" id="weeklyTitle">周回顾</h1>
        <p class="page-head__sub" id="weeklySub">只看已经发生的事实，不生成新的压力。</p>
      </div>
      <div class="page-head__side">
        <p>曲线断开的地方，是没写或没打分的那天</p>
        <p>空白不是洞，是数据</p>
      </div>
    </header>

    <div class="week-switch" role="group" aria-label="切换查看的周">
      <button class="week-switch__btn" id="weeklyPrev" type="button" data-action="weekly-prev">← 上一周</button>
      <div class="week-switch__center">
        <p class="week-switch__range" id="weeklyRange"></p>
        <p class="week-switch__meta">
          <span id="weeklyWeekKey"></span><span id="weeklyNowTag"></span>
          <button class="link-btn week-switch__reset" id="weeklyReset" type="button"
                  data-action="weekly-reset" hidden>回到本周</button>
        </p>
      </div>
      <button class="week-switch__btn" id="weeklyNext" type="button" data-action="weekly-next">下一周 →</button>
    </div>

    <div class="split">
      <div class="split__main">
        <p class="weekly-summary" id="weeklySummary"></p>

        <section class="card weekly-card chart-card" aria-labelledby="weeklyChartTitle">
          <div class="block-head">
            <h2 class="section-title" id="weeklyChartTitle">日分曲线</h2>
            <span class="section-note">周一到周日</span>
          </div>
          <div class="weekly-chart" id="weeklyChart"></div>
          <p class="chart-legend">1 基本没动　3 推进一点　5 很顺 · 没有分数的日子，线就断开</p>
        </section>

        <section class="card weekly-card" aria-labelledby="weeklyWillTitle">
          <div class="block-head">
            <h2 class="section-title" id="weeklyWillTitle">这周还想继续吗</h2>
            <span class="section-note">每周只问一次</span>
          </div>
          <div class="will-grid" id="weeklyWill"></div>
          <p class="block-foot" id="weeklyWillNote"></p>
        </section>
      </div>

      <aside class="split__side">
        <div id="weeklyDist"></div>
        <div id="weeklyFacts"></div>
      </aside>
    </div>
  </section>
</template>

<script setup lang="ts">
// weekly 页的静态骨架；动态区域由 @/ui/render 按现有模块渲染
</script>
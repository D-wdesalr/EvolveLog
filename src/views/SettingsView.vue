<template>
  <section class="page" data-page="settings" aria-labelledby="settingsTitle">
          <header class="page-head">
            <div>
              <p class="page-head__eyebrow">Local by default</p>
              <h1 class="page-head__title" id="settingsTitle">设置</h1>
              <p class="page-head__sub">数据只在这台设备，不需要登录账号。</p>
            </div>
          </header>
          <div class="settings-shell">
            <div class="settings-grid">
              <div class="settings-stack">
                <section class="card settings-group" aria-labelledby="appearanceTitle">
                  <h2 class="settings-group__title" id="appearanceTitle">外观</h2>
                  <p class="settings-group__desc">六套低饱和色调，换的是颜色，页面结构不动。</p>
                  <div class="settings-row">
                    <div class="settings-row__text">
                      <p class="settings-row__name">当前色调</p>
                      <p class="settings-row__note" id="settingsThemeName"></p>
                    </div>
                    <button class="button-quiet settings-row__action" type="button" data-action="settings-theme">换一套色调</button>
                  </div>
                </section>

                <section class="card settings-group" aria-labelledby="dataTitle">
                  <h2 class="settings-group__title" id="dataTitle">数据</h2>
                  <p class="settings-group__desc">导出的是完整 JSON。导入会替换这台设备上的现有内容。</p>
                  <div class="settings-row">
                    <div class="settings-row__text">
                      <p class="settings-row__name">导出全部数据</p>
                      <p class="settings-row__note">包含记录、建议状态、周评与 TD 图手动边；不会带出模型 key。</p>
                    </div>
                    <button class="button-ghost settings-row__action" type="button" data-action="export-open">导出</button>
                  </div>
                  <div class="settings-row">
                    <div class="settings-row__text">
                      <p class="settings-row__name">导入 JSON</p>
                      <p class="settings-row__note">可以选择文件，也可以粘贴文本；两种方式使用同一套校验。</p>
                    </div>
                    <label class="button-quiet settings-row__action settings-file">选择文件
                      <input id="importFile" type="file" accept=".json,application/json" hidden>
                    </label>
                  </div>
                  <textarea class="settings-textarea" id="importText" spellcheck="false" aria-label="粘贴要导入的 JSON" placeholder="把导出的 JSON 粘贴到这里"></textarea>
                  <div class="settings-actions">
                    <button class="button-quiet" type="button" data-action="import-prepare">检查并导入</button>
                  </div>
                  <p class="settings-error" id="importError" role="status" aria-live="polite" hidden></p>
                  <p class="settings-storage" id="storageNote" hidden>数据超过 3 MB，建议导一份。</p>
                  <div class="settings-row settings-row--demo">
                    <div class="settings-row__text">
                      <p class="settings-row__name">演示数据</p>
                      <p class="settings-row__note" id="demoState">一套 8 周的示例记录，用来把五个页面一次看全；随时可以一键清除，不会删掉你自己加的内容。</p>
                    </div>
                    <button class="button-quiet settings-row__action" type="button" id="demoLoad" data-action="demo-load">载入演示数据</button>
                  </div>
                  <div class="settings-actions" id="demoLinks" hidden>
                    <button class="link-button" type="button" id="demoReload" data-action="demo-reload">按今天重新载入</button>
                    <button class="link-button" type="button" id="demoClear" data-action="demo-clear">清除演示数据</button>
                  </div>
                </section>
              </div>

              <div class="settings-stack">
                <section class="card settings-group" aria-labelledby="modelTitle">
                  <h2 class="settings-group__title" id="modelTitle">模型</h2>
                  <p class="settings-group__desc">默认用内置免费额度增强建议（智谱 GLM-4.7-Flash，失败时切到火山方舟）；封存当天记录时会把当天记录与最近 7 天摘要发给模型服务。失败会自动回到本地规则，不影响记录与建议。</p>
                  <div class="settings-row">
                    <div class="settings-row__text">
                      <p class="settings-row__name">模型增强</p>
                      <p class="settings-row__note" id="modelEnhanceState">已开启 · 封存时用模型增强建议</p>
                    </div>
                    <button class="button-quiet settings-row__action" type="button" data-action="model-enhance-toggle" id="modelEnhanceBtn">关闭模型增强</button>
                  </div>
                  <details class="settings-advanced">
                    <summary>自己接模型（可选）</summary>
                    <p class="settings-note">不配置就用上面的内置免费模型。配置后，封存时的请求直接发到你填的接口，不经过内置代理；失败会回到本地规则。</p>
                    <p class="settings-row__name">模型名称</p>
                    <input class="settings-input" id="customModelName" type="text" spellcheck="false" autocomplete="off" placeholder="如 doubao-seed-2-2-turbo-261215">
                    <p class="settings-row__name">模型 key</p>
                    <input class="settings-input" id="customModelKey" type="password" spellcheck="false" autocomplete="off" placeholder="只存在这台设备">
                    <p class="settings-row__name">接口地址（可选）</p>
                    <input class="settings-input" id="customModelEndpoint" type="url" spellcheck="false" autocomplete="off" placeholder="留空使用火山方舟；其他 OpenAI 兼容地址需允许浏览器跨域">
                    <div class="settings-actions">
                      <button class="button-quiet" type="button" data-action="model-save">保存我的模型</button>
                      <button class="link-button" type="button" id="modelClear" data-action="model-clear" hidden>清除我的模型</button>
                    </div>
                    <p class="settings-row__note" id="customModelState">未配置 · 使用内置免费模型</p>
                  </details>
                  <p class="settings-note" id="modelNote" role="status" aria-live="polite" hidden></p>
                  <p class="settings-risk">开启模型增强时：默认把当天记录与最近 7 天摘要发给内置模型服务（智谱 / 火山方舟），不带账号、设备标识或内置 key；配置了自己的模型后，请求直接发到你填的接口，不再经过内置代理。关闭开关后不发出任何请求。自己的 key 只存在这台设备，导出时不会带出。</p>
                </section>

                <section class="card settings-group settings-privacy" aria-labelledby="privacyTitle">
                  <h2 class="settings-group__title" id="privacyTitle">隐私说明</h2>
                  <p class="settings-privacy__lead">记录只存在这个浏览器里，不需要账号。唯一的外发：开启「模型增强」并封存当天记录时，当天记录与最近 7 天摘要会发给模型服务（默认内置代理，配置了自己的模型则只发给你填的接口），不附带身份信息，可随时关闭。换设备请用导出。</p>
                  <p>记录与建议只存在用户自己的浏览器里，不收集、不做用户画像；只有开启模型增强时，才把当天的记录文本发给模型服务，不写库、不关联身份。</p>
                  <p>学习日志是相当私密的东西——今天学不会什么、几点开始走神、还想不想继续。这些东西放服务器上是风险，放本地是优点。</p>
                  <p>这不是功能缺失，是设计选择。</p>
                  <p>清除浏览器数据、换浏览器或换设备都不会自动带走这里的内容。需要迁移时，请从设置页导出 JSON，再在另一处导入。</p>
                </section>

                <section class="card settings-group" aria-labelledby="clearTitle">
                  <h2 class="settings-group__title" id="clearTitle">清空</h2>
                  <p class="settings-group__desc">删除这台设备上的记录、建议、周评与图边，保留当前色调。操作前会再次确认。</p>
                  <button class="button-quiet settings-danger" type="button" data-action="clear-open">清空全部数据</button>
                </section>
              </div>
            </div>
          </div>
        </section>
</template>

<script setup lang="ts">
// settings 页的静态骨架；动态区域由 @/ui/render 按现有模块渲染
</script>

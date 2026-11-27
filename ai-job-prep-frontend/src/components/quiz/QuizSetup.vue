<script setup lang="ts">
import type { KnowledgeBase } from '@/types/knowledge-base'

defineProps<{
  ragEnabled: boolean
  kbList: KnowledgeBase[]
  selectedKbIds: Set<number>
  canGenerate: boolean
  loading: boolean
  generationError: string
}>()
const emit = defineEmits<{ 'toggle-kb': [id: number]; start: [] }>()
const difficulty = defineModel<string>('difficulty', { required: true })
const questionCount = defineModel<number>('questionCount', { required: true })
const topic = defineModel<string>('topic', { required: true })
</script>

<template>
  <div class="qp-body">
    <div :class="['sel-layout', { 'without-kb': !ragEnabled }]">
      <!-- KB Grid -->
      <div v-if="ragEnabled">
        <div class="kb-grid">
          <button v-for="kb in kbList" :key="kb.id" type="button"
            :class="['kb-card', { selected: selectedKbIds.has(Number(kb.id)) }]"
            :aria-pressed="selectedKbIds.has(Number(kb.id))"
            @click="emit('toggle-kb', Number(kb.id))">
            <span class="kb-card-top">
              <span class="kb-info">
                <span class="kb-name">{{ kb.name }}</span>
                <span class="kb-desc">{{ kb.description || '' }}</span>
              </span>
              <span :class="['kb-chk', { on: selectedKbIds.has(Number(kb.id)) }]" aria-hidden="true">
                <svg v-if="selectedKbIds.has(Number(kb.id))" width="10" height="8" viewBox="0 0 10 8">
                  <path d="M1 4L3.5 6.5L9 1" stroke="var(--on-accent)" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </span>
            </span>
          </button>
        </div>
        <p class="sel-count" v-if="selectedKbIds.size === 0">选择参考知识库，或填写出题方向</p>
        <p class="sel-count" v-else>已选 {{ selectedKbIds.size }} 个知识库 · {{ questionCount }} 题</p>
      </div>

      <!-- Config Panel -->
      <div class="cfg">
        <h3>刷题配置</h3>

        <div class="cfg-grp">
          <div class="cfg-lbl">难度</div>
          <div class="diff-opts">
            <button :class="['diff-btn', { on: difficulty === 'easy' }]" @click="difficulty = 'easy'">简单</button>
            <button :class="['diff-btn', { on: difficulty === 'mixed' }]" @click="difficulty = 'mixed'">混合</button>
            <button :class="['diff-btn', { on: difficulty === 'medium' }]" @click="difficulty = 'medium'">中等</button>
            <button :class="['diff-btn', { on: difficulty === 'hard' }]" @click="difficulty = 'hard'">困难</button>
          </div>
        </div>

        <div class="cfg-grp">
          <label for="quiz-count" class="cfg-lbl">题目数量 <span class="cfg-val">{{ questionCount }}</span></label>
          <input id="quiz-count" type="range" min="5" max="20" v-model.number="questionCount" class="range" />
        </div>

        <div class="cfg-grp">
          <label for="quiz-topic" class="cfg-lbl">{{ selectedKbIds.size ? '出题方向（选填）' : '出题方向' }}</label>
          <input
            id="quiz-topic"
            v-model="topic"
            type="text"
            class="topic-input"
            placeholder="如：JVM、MySQL、Spring、Java基础"
          />
        </div>

        <button class="btn-start" :disabled="!canGenerate || loading" @click="emit('start')">
          {{ loading ? '出题中...' : '开始刷题' }}
          <span class="btn-start-hint" v-if="!loading">{{
            !canGenerate
              ? '请填写出题方向'
              : topic.trim()
                ? `出题方向：${topic.trim()} · ${questionCount} 题`
                : '优先练习薄弱点，无匹配时综合出题'
          }}</span>
        </button>
        <p v-if="generationError" class="generation-error" role="alert">{{ generationError }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sel-layout.without-kb { display: block; max-width: 700px; margin: 0 auto; }
.sel-layout { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 28px; padding-bottom: 24px; align-items: start; }
.kb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr)); gap: 10px; }
.kb-card {
  width: 100%; min-width: 0; text-align: left; color: var(--text); font-family: var(--font);
  background: var(--bg-glass); border: 1px solid var(--border);
  border-radius: var(--rad); padding: 16px;
  cursor: pointer; transition: all .2s;
}
.kb-card:hover { border-color: var(--border-active); background: var(--bg-hover); }
.kb-card.selected { border-color: var(--accent); background: var(--accent-glow); }
.kb-card-top { display: flex; justify-content: space-between; align-items: flex-start; }
.kb-info { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.kb-name { display: block; font-size: 14px; font-weight: 600; margin-bottom: 2px; }
.kb-desc { display: block; font-size: 12px; color: var(--text-dim); }
.kb-chk {
  width: 20px; height: 20px; border-radius: 6px;
  border: 1.5px solid var(--border);
  display: flex; align-items: center; justify-content: center;
  flex-shrink: 0; transition: all .15s;
}
.kb-chk.on { border-color: var(--accent); background: var(--accent); }

.sel-count { font-size: 12px; color: var(--text-dim); margin-top: 12px; }

/* Config Panel */
.cfg {
  background: var(--bg-glass); border: 1px solid var(--border);
  border-radius: var(--rad); padding: 24px; position: sticky; top: 0;
}
.cfg h3 { font-size: 13px; font-weight: 700; margin-bottom: 20px; }
.cfg-grp { margin-bottom: 20px; }
.cfg-lbl {
  display: flex; justify-content: space-between;
  font-size: 11px; color: var(--text-mut); font-weight: 600;
  text-transform: uppercase; letter-spacing: .3px; margin-bottom: 8px;
}
.cfg-val { font-family: var(--font-mono); color: var(--text); font-size: 12px; }

.diff-opts { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.diff-btn {
  padding: 8px; border-radius: var(--rad-xs); font-size: 12px;
  border: 1px solid var(--border); background: transparent;
  color: var(--text-mut); cursor: pointer; font-family: var(--font);
  font-weight: 500; transition: all .15s;
}
.diff-btn:hover { border-color: var(--border-active); color: var(--text); }
.diff-btn.on { border-color: var(--accent); background: var(--accent-glow); color: var(--accent); }

.range { -webkit-appearance: none; appearance: none; width: 100%; height: 4px; border-radius: 4px; background: var(--control-track); }
.range::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; border-radius: 50%; background: var(--accent); cursor: pointer; border: 2px solid var(--bg-root); box-shadow: 0 0 0 2px var(--accent); }
.range::-moz-range-thumb { width: 16px; height: 16px; border-radius: 50%; background: var(--accent); cursor: pointer; border: 2px solid var(--bg-root); box-shadow: 0 0 0 2px var(--accent); }

.topic-input {
  width: 100%; padding: 8px 12px; border-radius: var(--rad-xs);
  border: 1px solid var(--border); background: var(--bg-input);
  color: var(--text); font-size: 13px; font-family: var(--font);
  outline: none; transition: border-color .15s; box-sizing: border-box;
}
.topic-input::placeholder { color: var(--text-dim); }
.topic-input:focus { border-color: var(--accent); }

.btn-start {
  width: 100%; padding: 12px; border-radius: var(--rad-sm);
  border: none; background: var(--accent); color: var(--on-accent);
  font-size: 14px; font-weight: 700; cursor: pointer;
  font-family: var(--font); margin-top: 8px; transition: all .2s;
}
.btn-start:hover:not(:disabled) { background: var(--accent-dim); }
.btn-start:disabled { opacity: .3; cursor: not-allowed; }
.btn-start-hint { display: block; font-size: 12px; font-weight: 400; margin-top: 2px; overflow-wrap: anywhere; }
.generation-error { margin-top: 12px; color: var(--red); font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }

@media (max-width: 1100px) {
  .sel-layout { grid-template-columns: minmax(0, 1fr); gap: 20px; }
  .cfg { position: static; }
}
@media (max-width: 768px) {
  .cfg { padding: 16px; }
}
</style>

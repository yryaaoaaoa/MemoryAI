import type { App } from 'vue'
import {
  ElButton, ElCard, ElDialog, ElEmpty, ElForm, ElFormItem, ElIcon, ElInput,
  ElInputNumber, ElLoading, ElPagination, ElProgress, ElTable, ElTableColumn, ElTag, ElUpload,
} from 'element-plus'
import {
  ArrowLeft, ChatDotRound, Collection, DataLine, Document, EditPen, Expand, Fold, FolderOpened,
  Microphone, Moon, Notebook, Plus, Refresh, Search, Setting, Sunny, SwitchButton, Upload, UploadFilled, User,
} from '@element-plus/icons-vue'

import 'element-plus/es/components/base/style/css'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/card/style/css'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/empty/style/css'
import 'element-plus/es/components/form/style/css'
import 'element-plus/es/components/form-item/style/css'
import 'element-plus/es/components/icon/style/css'
import 'element-plus/es/components/input/style/css'
import 'element-plus/es/components/input-number/style/css'
import 'element-plus/es/components/loading/style/css'
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
// Pagination includes Select styles, and Table includes Scrollbar and Tooltip styles.
import 'element-plus/es/components/pagination/style/css'
import 'element-plus/es/components/progress/style/css'
import 'element-plus/es/components/table/style/css'
import 'element-plus/es/components/table-column/style/css'
import 'element-plus/es/components/tag/style/css'
import 'element-plus/es/components/upload/style/css'

const components = [
  ElButton, ElCard, ElDialog, ElEmpty, ElForm, ElFormItem, ElIcon, ElInput,
  ElInputNumber, ElPagination, ElProgress, ElTable, ElTableColumn, ElTag, ElUpload,
]
const icons = {
  ArrowLeft, ChatDotRound, Collection, DataLine, Document, EditPen, Expand, Fold, FolderOpened,
  Microphone, Moon, Notebook, Plus, Refresh, Search, Setting, Sunny, SwitchButton, Upload, UploadFilled, User,
}

export function installElementPlus(app: App) {
  for (const component of components) app.use(component)
  for (const [name, icon] of Object.entries(icons)) app.component(name, icon)
  app.use(ElLoading)
}

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { installElementPlus } from './plugins/element-plus'
import App from './App.vue'
import router from './router'
import './styles/global.scss'

document.documentElement.dataset.theme = localStorage.getItem('theme') === 'light' ? 'light' : 'dark'

const app = createApp(App)

app.use(createPinia())

app.use(router)
installElementPlus(app)
app.mount('#app')

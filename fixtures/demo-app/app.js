const projects = [
  {
    id: 'qa-agent',
    title: 'QA Agent · 全平台通用测试智能体',
    category: 'ai',
    summary: '以 Agent Skill + MCP Server 的形态接入多种宿主，做页面盲探和按源码生成用例。',
  },
  {
    id: 'merchant-portal',
    title: '商家后台微前端 Portal',
    category: 'frontend',
    summary: '一个 Portal 按配置承载多个业务子应用，主子分仓、独立发布。',
  },
  {
    id: 'demo-brand',
    title: '示例品牌 · 积分商城',
    category: 'frontend',
    summary: '覆盖 Web、微信小程序与 App 多端。',
  },
]

const posts = [
  {
    slug: 'qa-agent',
    title: 'QA Agent Skill + MCP',
    summary: '重 Skill、轻 MCP：测试判断留给模型，MCP 只保留机械动作。',
  },
]

const app = document.querySelector('#app')
const nav = document.querySelector('[data-testid="mobile-menu"]')
const menuToggle = document.querySelector('[data-testid="menu-toggle"]')
const themeToggle = document.querySelector('[data-testid="theme-toggle"]')

menuToggle.addEventListener('click', () => {
  nav.classList.toggle('open')
})

themeToggle.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
  setTheme(next)
})

function setTheme(theme) {
  document.documentElement.dataset.theme = theme
  localStorage.setItem('theme', theme)
}

setTheme(localStorage.getItem('theme') || 'light')

let projectFilter = 'all'

function projectCard(project) {
  return `
    <article class="card" data-testid="project-card-${project.id}">
      <h3>${project.title}</h3>
      <p>${project.summary}</p>
      <a href="#/projects/${project.id}" data-testid="project-link-${project.id}">查看详情 →</a>
    </article>
  `
}

function renderHome() {
  app.innerHTML = `
    <section class="hero">
      <p class="eyebrow">QAgent Proof / spike fixture</p>
      <h1>一个用来验证 release QA 流程的小应用。</h1>
      <p>它故意埋了三个 bug：项目详情路由、筛选重置、移动端菜单。</p>
      <div class="actions">
        <a class="button" href="#/projects" data-testid="home-projects">Projects</a>
        <a class="button" href="#/blog" data-testid="home-blog">Blog</a>
        <a class="button" href="#/resume" data-testid="home-resume">Resume</a>
      </div>
    </section>
    <section>
      <h2>精选项目</h2>
      <div class="grid">${projects.map(projectCard).join('')}</div>
    </section>
  `
}

function renderProjects() {
  const filtered =
    projectFilter === 'all'
      ? projects
      : projects.filter((project) => project.category === projectFilter)

  app.innerHTML = `
    <section>
      <p class="eyebrow">Projects</p>
      <h1>项目</h1>
      <div class="filters">
        <button data-filter="all" data-testid="filter-all" class="${projectFilter === 'all' ? 'active' : ''}">All</button>
        <button data-filter="ai" data-testid="filter-ai" class="${projectFilter === 'ai' ? 'active' : ''}">AI</button>
        <button data-filter="frontend" data-testid="filter-frontend" class="${projectFilter === 'frontend' ? 'active' : ''}">Frontend</button>
        <button data-testid="filter-reset">Reset</button>
      </div>
      <div class="grid">${filtered.map(projectCard).join('') || '<p>No projects.</p>'}</div>
    </section>
  `

  document.querySelector('[data-testid="filter-all"]').addEventListener('click', () => {
    projectFilter = 'all'
    renderProjects()
  })

  document.querySelector('[data-testid="filter-ai"]').addEventListener('click', () => {
    projectFilter = 'ai'
    renderProjects()
  })

  document.querySelector('[data-testid="filter-frontend"]').addEventListener('click', () => {
    projectFilter = 'frontend'
    renderProjects()
  })

  document.querySelector('[data-testid="filter-reset"]').addEventListener('click', () => {
    // BUG: 只更新按钮状态，没有重置 projectFilter
    document.querySelectorAll('[data-filter]').forEach((button) => {
      button.classList.toggle('active', button.dataset.filter === 'all')
    })
  })
}

function renderBlog() {
  app.innerHTML = `
    <section>
      <p class="eyebrow">Blog</p>
      <h1>Blog</h1>
      ${posts
        .map(
          (post) => `
          <article class="card">
            <h3>${post.title}</h3>
            <p>${post.summary}</p>
            <a href="#/blog/${post.slug}" data-testid="post-link-${post.slug}">阅读全文 →</a>
          </article>
        `,
        )
        .join('')}
    </section>
  `
}

function renderPost(slug) {
  const post = posts.find((item) => item.slug === slug)
  if (!post) {
    render404()
    return
  }

  app.innerHTML = `
    <article>
      <p class="eyebrow">Blog / ${post.slug}</p>
      <h1>${post.title}</h1>
      <p>${post.summary}</p>
      <p>这里是文章正文。QAgent Proof 用它来验证页面导航和内容加载。</p>
    </article>
  `
}

function renderResume() {
  app.innerHTML = `
    <section>
      <p class="eyebrow">Resume</p>
      <h1>RopeHuo</h1>
      <p>前端工程师 · AI Agent</p>
      <p>8 年经验，关注 AI Agent、AIGC 与工程质量。</p>
    </section>
  `
}

function render404() {
  app.innerHTML = `
    <section>
      <p class="eyebrow">404</p>
      <h1>页面不存在</h1>
      <p>这条路由没有被实现。</p>
    </section>
  `
}

function render() {
  const hash = location.hash || '#/'

  // BUG: 没有处理 #/projects/:id，项目详情会落到 404
  if (hash === '#/' || hash === '') renderHome()
  else if (hash === '#/projects') renderProjects()
  else if (hash === '#/blog') renderBlog()
  else if (hash.startsWith('#/blog/')) renderPost(hash.replace('#/blog/', ''))
  else if (hash === '#/resume') renderResume()
  else render404()
}

window.addEventListener('hashchange', render)
render()

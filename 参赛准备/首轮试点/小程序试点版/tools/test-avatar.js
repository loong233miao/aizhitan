const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const store = require('../aimatch/utils/store')
const { saveAvatar, selectedAvatar } = require('../aimatch/utils/avatar')
const png = fs.readFileSync(path.join(__dirname, '../aimatch/assets/tab-me.png')).toString('base64')

function setup (context, images) {
  const messages = []
  global.wx = {
    compressImage: options => images.small ? options.success({ tempFilePath: 'small' }) : options.fail({ errMsg: 'compressImage:fail' }),
    getFileSystemManager: () => ({ readFile: options => {
      const data = images[options.filePath]
      if (data) options.success({ data })
      else options.fail({ errMsg: 'readFile:fail' })
    } }),
    showToast: options => messages.push(options.title),
    showModal: options => messages.push(options.content)
  }
  const execute = context.mock.method(store, 'execute', async () => ({ ok: true }))
  return { execute, messages }
}

test('微信头像压缩不支持时仍能上传合规原图，取消选择不清空头像', async context => {
  const { execute, messages } = setup(context, { original: png })
  const picked = selectedAvatar({ detail: { avatarUrl: 'original' } })
  assert.ok(await saveAvatar(picked))
  assert.equal(await saveAvatar(selectedAvatar({ detail: { errMsg: 'chooseAvatar:fail cancel' } })), null)
  assert.deepEqual(messages, [])
  assert.equal(execute.mock.callCount(), 1)
  assert.deepEqual(execute.mock.calls[0].arguments, ['setAvatar', { image: png }])
})

test('相册大图优先用压缩结果，原图过大、无法读取以及格式错误分别提示', async context => {
  const images = { small: png, album: Buffer.alloc(262145).toString('base64'), other: 'R0lGODlh' }
  const { execute, messages } = setup(context, images)
  assert.ok(await saveAvatar('album'))
  assert.deepEqual(execute.mock.calls[0].arguments, ['setAvatar', { image: png }])
  delete images.small
  for (const item of ['album', 'missing', 'other']) assert.equal(await saveAvatar(item), null)
  assert.equal(execute.mock.callCount(), 1)
  assert.match(messages[0], /过大/)
  assert.match(messages[1], /读取失败/)
  assert.match(messages[2], /JPG/)
})

test('个人中心防止重复上传，保存后展示新图，加载失败时回退首字', async context => {
  const { execute } = setup(context, { small: png })
  const originalOnline = store.online
  store.online = true
  context.after(() => { store.online = originalOnline })
  context.mock.method(store, 'getMe', () => ({ avatar: 'https://example.org/new.png' }))
  let page
  global.Page = options => { page = options }
  require('../aimatch/pages/me/index')
  page.setData = patch => Object.assign(page.data, patch)
  const event = { detail: { avatarUrl: 'album' } }
  await Promise.all([page.onAvatar(event), page.onAvatar(event)])
  assert.equal(execute.mock.callCount(), 1)
  assert.equal(page.data.uploading, false)
  assert.equal(page.data.me.avatar, 'https://example.org/new.png')
  page.onAvatarError({ detail: { id: page.data.me.avatar } })
  assert.equal(page.data.failedAvatar, page.data.me.avatar)
})

test('同一头像并发请求合并，列表切换到新头像后不被旧请求覆盖', async () => {
  let component
  global.Component = options => { component = options }
  require('../aimatch/components/profile-photo/index')
  const calls = []
  const previous = Promise.withResolvers()
  global.wx = { cloud: { callFunction: async ({ data }) => {
    calls.push(data.data.id)
    if (data.data.id === 'old') return previous.promise
    return { result: { mime: 'image/png', image: png } }
  } } }
  const create = () => ({ ...component.methods, data: { photo: 'old' }, setData (patch) { Object.assign(this.data, patch) } })
  const first = create()
  const second = create()
  const pending = Promise.all([first.refresh('old'), second.refresh('old')])
  first.data.photo = 'new'
  await first.refresh('new')
  previous.resolve({ result: { mime: 'image/jpeg', image: 'previous' } })
  await pending
  assert.deepEqual(calls, ['old', 'new'])
  assert.equal(first.data.src, 'data:image/png;base64,' + png)
  assert.equal(second.data.src, 'data:image/jpeg;base64,previous')
})

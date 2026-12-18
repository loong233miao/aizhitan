const cache = new Map()

function loadPhoto (id) {
  if (!cache.has(id)) {
    const request = wx.cloud.callFunction({ name: 'aimatch', data: { action: 'getAvatar', data: { id } } })
      .then(({ result }) => {
        if (!result || !result.image || !['image/jpeg', 'image/png'].includes(result.mime)) throw new Error('头像不可用')
        return 'data:' + result.mime + ';base64,' + result.image
      })
    cache.set(id, request)
    if (cache.size > 24) cache.delete(cache.keys().next().value)
  }
  return cache.get(id)
}

Component({
  properties: {
    photo: { type: String, value: '', observer: 'refresh' },
    initial: String
  },
  data: { src: '' },
  methods: {
    async refresh (id) {
      this.setData({ src: '' })
      if (!id) return
      if (id.startsWith('cloud://')) return this.setData({ src: id })
      try {
        const src = await loadPhoto(id)
        if (id === this.data.photo) this.setData({ src })
      } catch (error) {
        if (id === this.data.photo) this.onError()
      }
    },
    onError () {
      cache.delete(this.data.photo)
      this.setData({ src: '' })
      this.triggerEvent('unavailable', { id: this.data.photo })
    }
  }
})

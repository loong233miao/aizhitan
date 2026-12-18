const { pickerUrl } = require('../../config/pdf.js')
const { pdfInfo, validatePart } = require('../../utils/attachment.js')

Page({
  data: { src: '' },

  onLoad () {
    const stack = getCurrentPages()
    const chat = stack[stack.length - 2]
    if (!chat || chat.route !== 'pages/chat/index' || !chat.cid || !/^https:\/\/[\w.-]+\//.test(pickerUrl)) return
    this.chat = chat
    this.cid = chat.cid
    if (wx.hideShareMenu) wx.hideShareMenu()
    this.setData({ src: pickerUrl })
  },

  onError () { this.setData({ src: '' }) },

  onReceive (event) {
    if (this.received || !this.chat || this.chat.disposed || this.chat.cid !== this.cid) return
    const packets = event.detail.data
    if (!Array.isArray(packets) || !packets.length) return
    try {
      const last = packets[packets.length - 1]
      if (last.kind !== 'pdf-ready') throw new Error('未收到完整 PDF，请改从微信聊天选择')
      const { name, bytes, parts } = pdfInfo(last.name, last.bytes)
      if (packets.length !== parts + 1) throw new Error('文件不完整，请改从微信聊天选择')
      const chunks = packets.slice(0, parts).map((packet, index) => {
        if (packet.kind !== 'pdf-part' || packet.index !== index) throw new Error('文件片段顺序错误')
        validatePart(packet.content, index, bytes)
        return packet.content
      })
      this.received = true
      this.chat.pendingPdf = { name, size: bytes, chunks, cid: this.cid }
      const stack = getCurrentPages()
      if (stack[stack.length - 1] === this.chat && this.chat.data.conv) this.chat.confirmLocalPdf()
    } catch (error) { wx.showToast({ title: error.message, icon: 'none' }) }
  }
})

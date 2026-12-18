const crypto = require('crypto')
const trust = require('./trust.js')

function validImage (text) {
  if (typeof text !== 'string' || text.length < 512 || text.length > 393216) return false
  const image = Buffer.from(text, 'base64')
  if (image.toString('base64') !== text || image.readUInt16BE(0) !== 0xffd8 || image.readUInt16BE(image.length - 2) !== 0xffd9) return false
  let dimensions = false
  for (let offset = 2; offset + 4 < image.length;) {
    if (image[offset] !== 255) return false
    const marker = image[offset + 1]
    const length = image.readUInt16BE(offset + 2)
    if (length < 2 || offset + 2 + length >= image.length) return false
    if (marker === 0xda) return dimensions
    if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) {
      const height = image.readUInt16BE(offset + 5)
      const width = image.readUInt16BE(offset + 7)
      dimensions = Math.min(width, height) >= 240 && Math.max(width, height) <= 1800
    }
    offset += length + 2
  }
  return false
}

function prepare (input) {
  const { type, images } = input
  if (typeof type !== 'string' || !Object.prototype.hasOwnProperty.call(trust.proofLabels, type) || !Array.isArray(images) || images.length !== trust.proofLabels[type].length ||
    new Set(images).size !== images.length || !images.every(validImage)) throw new Error('请按要求分别上传清晰、不同的脱敏凭证')
  const creditCode = type === 'company' && typeof input.creditCode === 'string' ? input.creditCode.trim().toUpperCase() : ''
  if (type === 'company' && !trust.validCreditCode(creditCode)) throw new Error('统一社会信用代码格式或校验位有误')
  return { images, creditCode, type }
}

function pending (room, id, actor) {
  const row = (room.verifications || []).find(item => item.id === id)
  if (!actor || !row || row.owner === actor || row.status !== 'pending' || row.proofVersion !== 2 || !trust.proofPattern.test(row.proofRef || '')) {
    throw new Error('材料不存在、已处理或不可查看')
  }
  return row
}

function inspect (row, document, actor) {
  if (!document || document.owner !== row.owner || document.application !== row.id || document.type !== row.type || row.owner === actor) {
    throw new Error('材料与申请不匹配')
  }
  const material = prepare(document)
  const receipt = crypto.createHash('sha256').update(JSON.stringify([row.proofRef, row.id, actor, material])).digest('hex')
  return { ...material, binding: trust.binding(row.owner), receipt }
}

module.exports = { prepare, inspect, pending }

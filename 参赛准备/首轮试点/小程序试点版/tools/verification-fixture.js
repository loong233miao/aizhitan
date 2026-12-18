const room = require('../aimatch/utils/room.js')
const addPreviews = require('../aimatch/utils/demo-previews.js')

function verified (state, owner = state.me.company_id) {
  const company = state.companies.find(item => item.id === owner)
  state.verifications = [{ id: 'vr_fixture', owner, subject: company.name, type: 'company', status: 'approved',
    proofVersion: 2, checked: true, reviewer: 'test-inspector' }]
  return state
}

function localFixture (memory) {
  const state = verified(room.fresh(false))
  addPreviews(state)
  memory.set('aimatch_pilot_v1', state)
}

const common = '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYa' + 'KCgo'.repeat(16) + 'KCj/wAARCADwAPADASIAAhEBAxEB/8QAFQABAQ' + 'A'.repeat(20) + 'j/xAAUEAE' + 'A'.repeat(21)
const images = [common + '/8QAFgEBAQE' + 'A'.repeat(19) + 'MF/8QAFBEB' + 'A'.repeat(21) + 'P/aAAwDAQACEQMRAD8AoEBoIg' + 'A'.repeat(447) + 'P/Z',
  common + '/8QAFAEB' + 'A'.repeat(21) + 'P/EABQRAQ' + 'A'.repeat(20) + 'D/2gAMAwEAAhEDEQA/AKc' + 'A'.repeat(449) + 'B//Z']

function materials (type = 'company') {
  return { type, consent: true, images: type === 'company' ? images : images.slice(0, 1), creditCode: '91000000A000000005' }
}

module.exports = { verified, localFixture, materials }

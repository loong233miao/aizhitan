function distanceKm (from, to) {
  if (!from || !to) return null
  const latitudeA = Number(from.latitude)
  const longitudeA = Number(from.longitude)
  const latitudeB = Number(to.latitude)
  const longitudeB = Number(to.longitude)
  if (![latitudeA, longitudeA, latitudeB, longitudeB].every(Number.isFinite)) return null

  const radians = degrees => degrees * Math.PI / 180
  const latitudeDelta = radians(latitudeB - latitudeA)
  const longitudeDelta = radians(longitudeB - longitudeA)
  const sinLatitude = Math.sin(latitudeDelta / 2)
  const sinLongitude = Math.sin(longitudeDelta / 2)
  const a = sinLatitude * sinLatitude + Math.cos(radians(latitudeA)) * Math.cos(radians(latitudeB)) * sinLongitude * sinLongitude
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function currentLocation () {
  return new Promise((resolve, reject) => {
    const getLocation = () => wx.getLocation({
      type: 'gcj02',
      isHighAccuracy: true,
      success: location => resolve({
        latitude: location.latitude,
        longitude: location.longitude,
        source: 'wx'
      }),
      fail: reject
    })

    if (typeof wx.requirePrivacyAuthorize === 'function') {
      wx.requirePrivacyAuthorize({ success: getLocation, fail: reject })
    } else {
      getLocation()
    }
  })
}

module.exports = { distanceKm, currentLocation }

# Changelog

## [0.1.3](https://github.com/PrivateAIM/node/compare/v0.1.2...v0.1.3) (2026-12-17)


### Features

* **server-messenger:** check the sender of an inbound message before holding it ([#87](https://github.com/PrivateAIM/node/issues/87)) ([90f038e](https://github.com/PrivateAIM/node/commit/90f038e2cd57b3670ea11f77a5171958adea3e7a))

## [0.1.2](https://github.com/PrivateAIM/node/compare/v0.1.1...v0.1.2) (2026-12-17)


### Features

* **server-messenger:** serve version and uptime on GET / ([33ee7dc](https://github.com/PrivateAIM/node/commit/33ee7dcf5e5062a13709a38a4b5eb3e4ca05e5e0))

## [0.1.1](https://github.com/PrivateAIM/node/compare/v0.1.0...v0.1.1) (2026-12-16)


### Bug Fixes

* **server-messenger:** keep subscription writes from blocking on the disk ([#82](https://github.com/PrivateAIM/node/issues/82)) ([ce24cde](https://github.com/PrivateAIM/node/commit/ce24cde91f24970bf4eb06681354091722f700a7))

## 0.1.0 (2026-12-16)


### Features

* add E2E crypto adapter (ICryptoService) ([#11](https://github.com/PrivateAIM/node/issues/11)) ([9ab037d](https://github.com/PrivateAIM/node/commit/9ab037d3864aea1a0a464da607de1f14cc0bc9d9))
* analysis authorization — scope binding + capability check ([#13](https://github.com/PrivateAIM/node/issues/13)) ([fb1fa78](https://github.com/PrivateAIM/node/commit/fb1fa78095d5db92b76e825149187023dcae3385))
* implement Hub-link client with SSE wakeup ([a70591d](https://github.com/PrivateAIM/node/commit/a70591d77fcecd31123fa9bd8f215037e5e5d35a))
* **node-message-broker:** container-facing message + participant endpoints ([#15](https://github.com/PrivateAIM/node/issues/15)) ([27fbd3f](https://github.com/PrivateAIM/node/commit/27fbd3f4c9acbdb345e864312e19c894ba0ad7be))
* **node-message-broker:** inbound dead-lettering + production config fail-fast (+ agent-guide docs) ([#19](https://github.com/PrivateAIM/node/issues/19)) ([91ede99](https://github.com/PrivateAIM/node/commit/91ede990c344efc230f1d655303ec7153045081e))
* **node-message-broker:** inbound delivery loop (wakeup → pull → decrypt → deliver) ([#16](https://github.com/PrivateAIM/node/issues/16)) ([90f712a](https://github.com/PrivateAIM/node/commit/90f712a5181bc11c03b2fd72da282ce774a38fc1))
* **node-messenger:** update dependencies and adopt their new features ([#57](https://github.com/PrivateAIM/node/issues/57)) ([60e1ef9](https://github.com/PrivateAIM/node/commit/60e1ef93d93d4b6e11596cd604c71873c4c7bc53))
* resolve analysis participants via server-core ([#12](https://github.com/PrivateAIM/node/issues/12)) ([f61a33d](https://github.com/PrivateAIM/node/commit/f61a33dcef183f01bec429bcd1e10dab1e72fb83))
* scaffold node message broker (plan 013 track b) ([a31c337](https://github.com/PrivateAIM/node/commit/a31c337f84c08976a305897cf0601f977024751e))
* **server-messenger:** get ready to replace the Java message broker ([#80](https://github.com/PrivateAIM/node/issues/80)) ([14c640e](https://github.com/PrivateAIM/node/commit/14c640e71b6d245c725032ce26078897a875531f))

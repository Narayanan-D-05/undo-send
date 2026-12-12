# Preprod runs, 12 December 2026

Every hash below is a transaction on the public Preprod testnet.

## Command line, product instance

The PRD values: 10 minute first-time delay, 1 hour minimum expiry, 10 bps fee.
A `just claim` made before the window opened was refused by the command line.

- launch the product Settings instance: [01cebc8996b50d370227458bfd8324708ef8d750b5c0646f00b637cf0fe363c8](https://preprod.cardanoscan.io/transaction/01cebc8996b50d370227458bfd8324708ef8d750b5c0646f00b637cf0fe363c8)
- `just send`: 10 ADA to a first-time recipient: [7c50096fc4848ec497872ec5d6c60ff23bcf673d2057a59bf2969171aed90757](https://preprod.cardanoscan.io/transaction/7c50096fc4848ec497872ec5d6c60ff23bcf673d2057a59bf2969171aed90757)
- `just batch`: two payments: [ede354d27dd23edeae2e290ce8eb72145695a325b42976ded4fdf127a1697e6d](https://preprod.cardanoscan.io/transaction/ede354d27dd23edeae2e290ce8eb72145695a325b42976ded4fdf127a1697e6d)
- `just cancel`, first payment of the batch: [71c536844cdf22ccf581c730be8dfefba77dbd54977adb657e705e592262ea0e](https://preprod.cardanoscan.io/transaction/71c536844cdf22ccf581c730be8dfefba77dbd54977adb657e705e592262ea0e)
- `just cancel`, second payment of the batch: [7440ea88d63aca7bd699739366e33253cf9d905bbf011f6eede21dc3988b24bc](https://preprod.cardanoscan.io/transaction/7440ea88d63aca7bd699739366e33253cf9d905bbf011f6eede21dc3988b24bc)
- pause: propose: [69c89fc3ea475b41ca0880166b15038e20e1c958a136a74f2bd7999f4ad9d088](https://preprod.cardanoscan.io/transaction/69c89fc3ea475b41ca0880166b15038e20e1c958a136a74f2bd7999f4ad9d088)
- pause: apply: [fa24bac330f16088d24de1b8188206ba3fa3cf7fb8afa9f211a06c3154d6d0e6](https://preprod.cardanoscan.io/transaction/fa24bac330f16088d24de1b8188206ba3fa3cf7fb8afa9f211a06c3154d6d0e6)
- unpause: propose: [56c37d2ecc5942ff6a902e4b09a041f5357246e2016041225f3b05613fe68cb5](https://preprod.cardanoscan.io/transaction/56c37d2ecc5942ff6a902e4b09a041f5357246e2016041225f3b05613fe68cb5)
- unpause: apply: [308fd8d96eb8cd2732beb9eb6447a7557eb6363a699f7707c7c6809a0230af7d](https://preprod.cardanoscan.io/transaction/308fd8d96eb8cd2732beb9eb6447a7557eb6363a699f7707c7c6809a0230af7d)
- `just claim`, after the 10 minute window opened: [6d1d4396f1df2944cdb4954878ff8b99deaef1c021b9fb3e8ebccce70f4dbed6](https://preprod.cardanoscan.io/transaction/6d1d4396f1df2944cdb4954878ff8b99deaef1c021b9fb3e8ebccce70f4dbed6)
- revoke the trust receipt: [683bf892d2566f8b0e7d7c3a86d612818d19b848a9f31d09322488459b969810](https://preprod.cardanoscan.io/transaction/683bf892d2566f8b0e7d7c3a86d612818d19b848a9f31d09322488459b969810)

## End-to-end scenarios (`just e2e`), test instance

10 of 10 passed. This instance has a 1 minute delay and 2 minute minimum expiry
and a 100 bps fee. "Rejected by the node" means the transaction was built without
local evaluation, submitted, and refused by Preprod.

- reset: revoke trust in recipient: [1e3bdba7216c67dcf27e81b4133090676535ee0e4922b3607eda8797164d31c8](https://preprod.cardanoscan.io/transaction/1e3bdba7216c67dcf27e81b4133090676535ee0e4922b3607eda8797164d31c8)

Script address `addr_test1wpfxq0f580cjzhpqgnd6yf9nh6lgcm7as487gsn5g59p7ggafll4y`, policy id `52603d343bf1215c2044dba224b3bebe8c6fdd854fe44274450a1f21`

- send 150 ADA to a first-time recipient: [9ba87a6f1b5481a4b342de17623fec99ec7fd1d7663afe1430b2b9a2aa8921f4](https://preprod.cardanoscan.io/transaction/9ba87a6f1b5481a4b342de17623fec99ec7fd1d7663afe1430b2b9a2aa8921f4)
- recipient claims: [256a26916beb059863cab1b6e4e59de3a6fcebe2dd801b1693f14cdfd1449857](https://preprod.cardanoscan.io/transaction/256a26916beb059863cab1b6e4e59de3a6fcebe2dd801b1693f14cdfd1449857)
- send 20 ADA to a trusted recipient: [ffde9270cc203317228e4e9302f0455c2e2702e97eefa029d7545d7cc3b5ba26](https://preprod.cardanoscan.io/transaction/ffde9270cc203317228e4e9302f0455c2e2702e97eefa029d7545d7cc3b5ba26)
- trusted recipient claims at once: [12ba482c6cd8762fdfac69dd16976ab2c5811e073c6d53b05bb56a59f29652a5](https://preprod.cardanoscan.io/transaction/12ba482c6cd8762fdfac69dd16976ab2c5811e073c6d53b05bb56a59f29652a5)
- send 100 ADA to a look-alike address: [a14da5870bae8e4e6d46c2d9450cd24f0036ee8117bbdbafb0ed8e494dea1e9c](https://preprod.cardanoscan.io/transaction/a14da5870bae8e4e6d46c2d9450cd24f0036ee8117bbdbafb0ed8e494dea1e9c)
- rejected by the node: poisoner claims before the window opens (ValidationTagMismatch)
- rejected by the node: someone else claims the send (ValidationTagMismatch)
- rejected by the node: recipient cancels the sender's send (ValidationTagMismatch)
- sender cancels and gets 100 ADA back: [a0af1baf97dd490cee35848932ce46ec41a8578a9609e676059b2d6d9e235160](https://preprod.cardanoscan.io/transaction/a0af1baf97dd490cee35848932ce46ec41a8578a9609e676059b2d6d9e235160)
- rejected by the node: poisoner creates a send in the victim's name (ValidationTagMismatch)
- send marked trusted without a receipt: [f80a234fa1f84d999e01c8b64373f7b82fd1dfef60b28e172987de7fee841546](https://preprod.cardanoscan.io/transaction/f80a234fa1f84d999e01c8b64373f7b82fd1dfef60b28e172987de7fee841546)
- rejected by the node: claim of a falsely trusted send (ValidationTagMismatch)
- sender cancels it: [4922d725b47fd5c280372a6a07c085bb4eb215657a90ce01d94184f82fbeebb8](https://preprod.cardanoscan.io/transaction/4922d725b47fd5c280372a6a07c085bb4eb215657a90ce01d94184f82fbeebb8)
- mint a test token: [b36d8fb847cb64bb01d3fa51e09cefbe1ddacd15a7f4e88c49f410be92f676d5](https://preprod.cardanoscan.io/transaction/b36d8fb847cb64bb01d3fa51e09cefbe1ddacd15a7f4e88c49f410be92f676d5)
- send 10,000 tUSDM: [c1cb6ab9665c5436f1ea4bfe9d21d0390129e4f4ff76daaa3bb7f170f8a19c70](https://preprod.cardanoscan.io/transaction/c1cb6ab9665c5436f1ea4bfe9d21d0390129e4f4ff76daaa3bb7f170f8a19c70)
- recipient claims the token: [24cb77a894d765aa4123782ee0b44efeef06b75d0a9e2847f53ded205af7b402](https://preprod.cardanoscan.io/transaction/24cb77a894d765aa4123782ee0b44efeef06b75d0a9e2847f53ded205af7b402)
- batch: a typo address and an unclaimed payment: [0b615c8e4833854a9df011b3b9ebea1b89570195b06dec63b12903272f3efa96](https://preprod.cardanoscan.io/transaction/0b615c8e4833854a9df011b3b9ebea1b89570195b06dec63b12903272f3efa96)
- rejected by the node: refund before expiry (ValidationTagMismatch)
- rejected by the node: claim after expiry (ValidationTagMismatch)
- rejected by the node: keeper keeps more than the allowed tip (ValidationTagMismatch)
- keeper refunds an expired send: [0c6d8274009e8909af6f30bfacc0087780667049af5d2087ad2a9c2ece8782e7](https://preprod.cardanoscan.io/transaction/0c6d8274009e8909af6f30bfacc0087780667049af5d2087ad2a9c2ece8782e7)
- keeper refunds an expired send: [53dda27f3790b6f4f4fd4a699ccfa255d1c1e5d5578a999fc96afb90123cf09e](https://preprod.cardanoscan.io/transaction/53dda27f3790b6f4f4fd4a699ccfa255d1c1e5d5578a999fc96afb90123cf09e)
- batch: two payments before a pause: [b1067921d71faaedba429ba3ab762c135db159c0ba5352d653a31881f2e4927f](https://preprod.cardanoscan.io/transaction/b1067921d71faaedba429ba3ab762c135db159c0ba5352d653a31881f2e4927f)
- propose paused=true: [9d4b96b5132cdf610aa4347bd3c9553a4a792a6f59496aeea4a3d7a76a71f286](https://preprod.cardanoscan.io/transaction/9d4b96b5132cdf610aa4347bd3c9553a4a792a6f59496aeea4a3d7a76a71f286)
- apply paused=true: [990a7d9d9de4630238408c21a05d2d1518856cdf73865a6776773367448c03c4](https://preprod.cardanoscan.io/transaction/990a7d9d9de4630238408c21a05d2d1518856cdf73865a6776773367448c03c4)
- rejected by the node: claim while paused (ValidationTagMismatch)
- sender cancels while paused: [f98618bc0b94dc13b3a3bdf2501d1396c25c828a019cb38ed0bfe817bc145683](https://preprod.cardanoscan.io/transaction/f98618bc0b94dc13b3a3bdf2501d1396c25c828a019cb38ed0bfe817bc145683)
- propose paused=false: [2a86aa329d5b00897cf1358dedd94a485efc6f1f8d2ed01fecc9310c49bd70ab](https://preprod.cardanoscan.io/transaction/2a86aa329d5b00897cf1358dedd94a485efc6f1f8d2ed01fecc9310c49bd70ab)
- apply paused=false: [4de321bca8fa972c57ee83a18c5187f8e119f3413aca97bf2456b9b7a8b39c55](https://preprod.cardanoscan.io/transaction/4de321bca8fa972c57ee83a18c5187f8e119f3413aca97bf2456b9b7a8b39c55)
- recipient claims after unpause: [9e92c091c6898d25f400dd21d019f4203d706d0bdd60d679c8deb7dd1ef3eea4](https://preprod.cardanoscan.io/transaction/9e92c091c6898d25f400dd21d019f4203d706d0bdd60d679c8deb7dd1ef3eea4)
- sender revokes trust: [1c297d94204b0c4762f029a3933982b64c1246649603972e2148535afc0ce64e](https://preprod.cardanoscan.io/transaction/1c297d94204b0c4762f029a3933982b64c1246649603972e2148535afc0ce64e)
- the poisoner's UTxOs are unchanged after every rejected attack

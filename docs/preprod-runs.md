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

## Tokens, refunds, notifications and agents, by hand

Run on the product instance. Both payments below went to an address nobody holds
the key of, with the 1 hour minimum expiry. `just claim`, `cancel`, `batch` and
`pause` are in the section above.

- `just send-token`: 500 tUSDM (with 2.5 ADA) from the recipient wallet: [9b2487236f40d319759d3e5bfd083af1ce4ea34b679208bde3497e6bdb4e487a](https://preprod.cardanoscan.io/transaction/9b2487236f40d319759d3e5bfd083af1ce4ea34b679208bde3497e6bdb4e487a)
- `just send`: 8 ADA from the sender wallet: [f71d9275fcc4c7e9ac85f5cd79954269f7ffb7a4f287b49241a7a2f365886ebe](https://preprod.cardanoscan.io/transaction/f71d9275fcc4c7e9ac85f5cd79954269f7ffb7a4f287b49241a7a2f365886ebe)
- `just refund` after expiry: 500 tUSDM and 2.3 ADA back, 0.2 ADA keeper tip: [eca996ee1a6fc70fb8efdaeebd6ab314f4b502c21bb9f45357bc146beca321f8](https://preprod.cardanoscan.io/transaction/eca996ee1a6fc70fb8efdaeebd6ab314f4b502c21bb9f45357bc146beca321f8)
- `keeper --once` after expiry: 7.8 ADA back, 0.2 ADA keeper tip: [140568d184bac4cf32cbb019217345791bb0249d387ac32475769d2f5322978d](https://preprod.cardanoscan.io/transaction/140568d184bac4cf32cbb019217345791bb0249d387ac32475769d2f5322978d)

`just notify`, pointed at a webhook receiver on localhost, delivered `created`,
`claim_open`, `expired` and `settled` for these two payments.

An agent wallet (`agent_receiver`), address
`addr_test1wpgexapmna4amkarfhzmhw6qtj04l0ptxmmzx52c3d8r0cq263vef`. An earlier
end-to-end run registered it (the first line below); the other three were run by
hand:

- register the agent's account, by `just e2e`: [a1ce3f70f93836fa360c4b7a1250bf33204a564955436d0aed64fbf51ed38482](https://preprod.cardanoscan.io/transaction/a1ce3f70f93836fa360c4b7a1250bf33204a564955436d0aed64fbf51ed38482)
- `just send <agent> 12000000 --script`: [a6e2c526d3f05c5c0c22da92ccc381d0e8302b79377fd54d0a0d5de58052fa66](https://preprod.cardanoscan.io/transaction/a6e2c526d3f05c5c0c22da92ccc381d0e8302b79377fd54d0a0d5de58052fa66)
- `just agent-claim` after the 10 minute window opened: [df0fc05a4d015747a195e12c093c087c0acd4ea44bbebbf68a32675698df276b](https://preprod.cardanoscan.io/transaction/df0fc05a4d015747a195e12c093c087c0acd4ea44bbebbf68a32675698df276b)
- `just agent-sweep`: [0436adec85b321084c636c5e65d00d5b104a3ab2e49d18c943c4713cf4fe61b6](https://preprod.cardanoscan.io/transaction/0436adec85b321084c636c5e65d00d5b104a3ab2e49d18c943c4713cf4fe61b6)

## End-to-end scenarios (`just e2e`), test instance

11 of 11 passed, started 13:51 UTC at commit `aa34bc2`. This instance has a
1 minute delay, a 2 minute minimum expiry and a 100 bps fee. "Rejected by the
node" means the transaction was built without local evaluation, submitted, and
refused by Preprod.

- apply a leftover proposal: [74ec5e543b6d9985274908cde8b0c1a2b92bf056bbf1f6b76a01563efac823e2](https://preprod.cardanoscan.io/transaction/74ec5e543b6d9985274908cde8b0c1a2b92bf056bbf1f6b76a01563efac823e2)
- propose paused=false: [0c91c65299ce3f5b0763c058d7de73d770e6ae39f44ea2aff3ec4979870e43b6](https://preprod.cardanoscan.io/transaction/0c91c65299ce3f5b0763c058d7de73d770e6ae39f44ea2aff3ec4979870e43b6)
- apply paused=false: [a403b8d41cb5ac69a93c4d4e610b4c3114caa026d69bb69123b8056eec360b1f](https://preprod.cardanoscan.io/transaction/a403b8d41cb5ac69a93c4d4e610b4c3114caa026d69bb69123b8056eec360b1f)
- reset: revoke trust in recipient: [37c06ad8aeac2b3b2e25e1b216b1e6d41b1b04629af708e61528f62cf6a124dd](https://preprod.cardanoscan.io/transaction/37c06ad8aeac2b3b2e25e1b216b1e6d41b1b04629af708e61528f62cf6a124dd)
- reset: revoke trust in agent: [086830506cbca04b7e27df840e40af03602cf360cdfc1a685ad9eb8e185b021a](https://preprod.cardanoscan.io/transaction/086830506cbca04b7e27df840e40af03602cf360cdfc1a685ad9eb8e185b021a)

Script address `addr_test1wpfxq0f580cjzhpqgnd6yf9nh6lgcm7as487gsn5g59p7ggafll4y`, policy id `52603d343bf1215c2044dba224b3bebe8c6fdd854fe44274450a1f21`

- send 150 ADA to a first-time recipient: [90cae00d93cfce6f710cb43d9206e1aee31cb892bbab7d81071d6e2a05753387](https://preprod.cardanoscan.io/transaction/90cae00d93cfce6f710cb43d9206e1aee31cb892bbab7d81071d6e2a05753387)
- recipient claims: [e1b6858b99cc9c73d8242b2155b42b3b3b3a774c345fe4daf54b1788d3039620](https://preprod.cardanoscan.io/transaction/e1b6858b99cc9c73d8242b2155b42b3b3b3a774c345fe4daf54b1788d3039620)
- webhook received created, claim_open and settled for that send
- send 40 ADA to an agent wallet: [f8b674798aa67824b58592715ed7f8c491606584345fd68aa3d8f65446bfe452](https://preprod.cardanoscan.io/transaction/f8b674798aa67824b58592715ed7f8c491606584345fd68aa3d8f65446bfe452)
- rejected by the node: claim for an agent without its script running (ValidationTagMismatch)
- agent claims by withdraw-0: [20c054a0581ec309c7d516b497dd21abdea75272ad397d745a05baac6874d5b1](https://preprod.cardanoscan.io/transaction/20c054a0581ec309c7d516b497dd21abdea75272ad397d745a05baac6874d5b1)
- operator moves the funds out of the agent: [f78645556009cfdb81efca9ed8c79ecf1f6a0aa68e65cbdc9c441731654915fe](https://preprod.cardanoscan.io/transaction/f78645556009cfdb81efca9ed8c79ecf1f6a0aa68e65cbdc9c441731654915fe)
- send 20 ADA to a trusted recipient: [34f9d9e00e29e73db21fe40b0ebdbd602fb233c6991074ca67a68994ad906bfd](https://preprod.cardanoscan.io/transaction/34f9d9e00e29e73db21fe40b0ebdbd602fb233c6991074ca67a68994ad906bfd)
- trusted recipient claims at once: [40a94d04fd2a29078483b60339cc3f6fc9f4918e84cfc0a7ad19181934ac4e1c](https://preprod.cardanoscan.io/transaction/40a94d04fd2a29078483b60339cc3f6fc9f4918e84cfc0a7ad19181934ac4e1c)
- send 100 ADA to a look-alike address: [5238ac33d94b3250c06f2a9271677f08eb222c4f4888fa3f57fd49dc3f9ca811](https://preprod.cardanoscan.io/transaction/5238ac33d94b3250c06f2a9271677f08eb222c4f4888fa3f57fd49dc3f9ca811)
- rejected by the node: poisoner claims before the window opens (ValidationTagMismatch)
- rejected by the node: someone else claims the send (ValidationTagMismatch)
- rejected by the node: recipient cancels the sender's send (ValidationTagMismatch)
- sender cancels and gets 100 ADA back: [2d54510546b0db4902ba3f6335b341682e8ba3efe23a300da436ae832c7b6b60](https://preprod.cardanoscan.io/transaction/2d54510546b0db4902ba3f6335b341682e8ba3efe23a300da436ae832c7b6b60)
- rejected by the node: poisoner creates a send in the victim's name (ValidationTagMismatch)
- send marked trusted without a receipt: [85c0a2f6abab2a3d05997a70c645f16e770f064041e930d9ed7e5697900d1355](https://preprod.cardanoscan.io/transaction/85c0a2f6abab2a3d05997a70c645f16e770f064041e930d9ed7e5697900d1355)
- rejected by the node: claim of a falsely trusted send (ValidationTagMismatch)
- sender cancels it: [a7ffb350f940efae151c638d4458c845c7cb4c6a4ddeb954b33b045371b26b7b](https://preprod.cardanoscan.io/transaction/a7ffb350f940efae151c638d4458c845c7cb4c6a4ddeb954b33b045371b26b7b)
- mint a test token: [5172330751c33d10500bd0bc1ca7c6e031c0616d638db0d87e285605851bce51](https://preprod.cardanoscan.io/transaction/5172330751c33d10500bd0bc1ca7c6e031c0616d638db0d87e285605851bce51)
- send 10,000 tUSDM: [aa4573f8b61181ebe476054413843a78a4a23f737a6bd7fd67af69c509fe8158](https://preprod.cardanoscan.io/transaction/aa4573f8b61181ebe476054413843a78a4a23f737a6bd7fd67af69c509fe8158)
- recipient claims the token: [95dc484f86003cf888b38718a577d6006e90fcdfbbed357a208b38202f31ecad](https://preprod.cardanoscan.io/transaction/95dc484f86003cf888b38718a577d6006e90fcdfbbed357a208b38202f31ecad)
- batch: a typo address and an unclaimed payment: [623ea8c1ba35f3a270753ba539b9545ab140c077c75378df5d7283bf894b6746](https://preprod.cardanoscan.io/transaction/623ea8c1ba35f3a270753ba539b9545ab140c077c75378df5d7283bf894b6746)
- rejected by the node: refund before expiry (ValidationTagMismatch)
- rejected by the node: claim after expiry (ValidationTagMismatch)
- rejected by the node: keeper keeps more than the allowed tip (ValidationTagMismatch)
- keeper refunds an expired send: [49c590104968cf2c02e7a17f491bce5ac643f5bf96e739f259d652d244852ef3](https://preprod.cardanoscan.io/transaction/49c590104968cf2c02e7a17f491bce5ac643f5bf96e739f259d652d244852ef3)
- keeper refunds an expired send: [466e859ee3905a818da8f107ac8e674ce30c9d89771ca6bee78e40f4fa65bfce](https://preprod.cardanoscan.io/transaction/466e859ee3905a818da8f107ac8e674ce30c9d89771ca6bee78e40f4fa65bfce)
- batch: two payments before a pause: [62d03068f387e772a290b896028b500e513183d8178db7a5773bcd7988388756](https://preprod.cardanoscan.io/transaction/62d03068f387e772a290b896028b500e513183d8178db7a5773bcd7988388756)
- propose paused=true: [dbedb385242833a7adea9752e5723beac4fb5924d1ea1a46eec2d085d9f0b2ea](https://preprod.cardanoscan.io/transaction/dbedb385242833a7adea9752e5723beac4fb5924d1ea1a46eec2d085d9f0b2ea)
- apply paused=true: [d76c1d2598a9b255f15b953f7ee2702b63a5a6a00d880e4875bce405a4176bc6](https://preprod.cardanoscan.io/transaction/d76c1d2598a9b255f15b953f7ee2702b63a5a6a00d880e4875bce405a4176bc6)
- rejected by the node: claim while paused (ValidationTagMismatch)
- sender cancels while paused: [902aa8685c9cce50fd212f24d5704581adc91d9573dd0b36819d1af374dc4239](https://preprod.cardanoscan.io/transaction/902aa8685c9cce50fd212f24d5704581adc91d9573dd0b36819d1af374dc4239)
- propose paused=false: [baf606c1e41773a5a2c374273b4322e5e27b1731065ed059a645712464b0a46f](https://preprod.cardanoscan.io/transaction/baf606c1e41773a5a2c374273b4322e5e27b1731065ed059a645712464b0a46f)
- apply paused=false: [aa70776d8fc0720397cd51b2ed943ddc77d79f9fd9020916640f69c48c5a31ee](https://preprod.cardanoscan.io/transaction/aa70776d8fc0720397cd51b2ed943ddc77d79f9fd9020916640f69c48c5a31ee)
- recipient claims after unpause: [52c8995ca6bf354c31bc237cf5b7dee1fd8dae482355f085b41c32c82000ffb1](https://preprod.cardanoscan.io/transaction/52c8995ca6bf354c31bc237cf5b7dee1fd8dae482355f085b41c32c82000ffb1)
- sender revokes trust: [992959c7c530425477d05c31912c73872f0958e04cdfac6b62bb72b2ca63815a](https://preprod.cardanoscan.io/transaction/992959c7c530425477d05c31912c73872f0958e04cdfac6b62bb72b2ca63815a)
- the poisoner's UTxOs are unchanged after every rejected attack

## Driven through the web app

Signed by a test CIP-30 wallet injected into the browser, not by a wallet
extension. The app also showed the node refusing an early claim, which leaves no
transaction.

- send 5 ADA to an address nobody holds a key for: [f5758f22d61d3b307c0d47264e08ea9b831ac158ff34d8f60c9f2f2bb12cbab1](https://preprod.cardanoscan.io/transaction/f5758f22d61d3b307c0d47264e08ea9b831ac158ff34d8f60c9f2f2bb12cbab1)
- claim from the inbox: [17331a31bca66682cf2242356ae5751e688cd68489e8cdab8aef6693bc5f997c](https://preprod.cardanoscan.io/transaction/17331a31bca66682cf2242356ae5751e688cd68489e8cdab8aef6693bc5f997c)
- cancel from the outbox: [5e2a2649dc55d221b664af563d06ff2da12672632abebf47f19287be7c30e638](https://preprod.cardanoscan.io/transaction/5e2a2649dc55d221b664af563d06ff2da12672632abebf47f19287be7c30e638)
- revoke a trusted recipient: [ba3ed83b4424e5ac211e0abc0481a22b9ff2fa91e6eb7c3a98206eda1a62d8d5](https://preprod.cardanoscan.io/transaction/ba3ed83b4424e5ac211e0abc0481a22b9ff2fa91e6eb7c3a98206eda1a62d8d5)
- first of two sends to one recipient (production build): [04f7dd66812a8c667cc0a29b69ed0d1343130cc218174c3b7fc4cc39f233f8aa](https://preprod.cardanoscan.io/transaction/04f7dd66812a8c667cc0a29b69ed0d1343130cc218174c3b7fc4cc39f233f8aa)
- second of the two: [e6318702bebc53a954ea87fa7106966dc6bdab2d2823293cb4957708ddc43b97](https://preprod.cardanoscan.io/transaction/e6318702bebc53a954ea87fa7106966dc6bdab2d2823293cb4957708ddc43b97)
- "Claim all", first transaction: [af1ce6b88e6bf30b3d38dc30058221b9d4b35fdc3c6052720e5261ea82780ff4](https://preprod.cardanoscan.io/transaction/af1ce6b88e6bf30b3d38dc30058221b9d4b35fdc3c6052720e5261ea82780ff4)
- "Claim all", second transaction: [f46b25cbcafeea06581a366ae5ad5138a0e79ad09a279f6f86da4572ba377250](https://preprod.cardanoscan.io/transaction/f46b25cbcafeea06581a366ae5ad5138a0e79ad09a279f6f86da4572ba377250)
- send made to take app screenshots: [8708fbb95599c503411f25fdf4e4becea61811f5ca726fb6b476ed100546d724](https://preprod.cardanoscan.io/transaction/8708fbb95599c503411f25fdf4e4becea61811f5ca726fb6b476ed100546d724)
- cancel of that send: [8a2b579de94898db6fb2af33257c81af4a9ba258184dd8b2d3a54fb8f547b917](https://preprod.cardanoscan.io/transaction/8a2b579de94898db6fb2af33257c81af4a9ba258184dd8b2d3a54fb8f547b917)

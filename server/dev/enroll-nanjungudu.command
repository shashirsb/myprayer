#!/bin/zsh
# Run manually on the development Mac. Never enroll another account or replace a photo.
set -euo pipefail
umask 077
cd "$HOME/.myprayer-laptop-batches-1-11"
container=myprayer-laptop-11-staff-1
[[ "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" == unix://* && "${DOCKER_HOST:-unix:///var/run/docker.sock}" == unix://* ]]
mount_source="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/run/enrollments"}}{{.Source}}{{end}}{{end}}' "$container")"
[[ "${mount_source#/host_mnt}" == "$PWD/enrollments" ]] || { print -u2 'Expected the local test enrollment folder.'; exit 1; }
account() {
  docker exec -i -w /app "$container" node --input-type=module - "$1" <<'JS'
import {MongoClient} from 'mongodb';
import {access} from 'node:fs/promises';
const e=process.env;
if(e.NODE_ENV!=='development' || e.MYPRAYER_ENVIRONMENT!=='development' || e.MONGODB_URI!=='mongodb://myprayer-laptop-mongo:27017/?directConnection=true' ||
   e.MONGODB_DB!=='myprayer_laptop' || e.PORTAL_ORIGIN!=='https://localhost:9443' || e.PHOTO_MODE!=='opencv' ||
   e.PHOTO_REFERENCE_DIR!=='/run/enrollments' || e.MYPRAYER_DEV_SHARED_LOGIN!=='enabled' || e.K_SERVICE || e.KUBERNETES_SERVICE_HOST)
  throw Error('Local camera development stack required');
const client=new MongoClient(e.MONGODB_URI,{serverSelectionTimeoutMS:6000});
try {
  const db=client.db(e.MONGODB_DB);
  const login='syn-nan-deepa-kulkarni', institution='syn-temple-a';
  const filter={synthetic:true,enabled:true,id:login,staffLogin:login,enrollment:null,
    assignments:{$elemMatch:{institution,role:'cashier',station:'syn-counter-01'}}};
  const users=db.collection('staff_accounts');
  if(!await db.collection('temple_registry').findOne({id:institution,name:'Nanjungudu Temple'}) ||
     await users.countDocuments(filter)!==1) throw Error('Cashier missing or already enrolled. No photo replaced.');
  const enrollment=process.argv[2];
  if(enrollment!=='check') {
    if(!/^nan-[0-9a-f]{32}$/.test(enrollment)) throw Error('Unexpected enrollment ID');
    await access('/run/enrollments/'+enrollment+'.jpg',4);
    if((await users.updateOne(filter,{$set:{enrollment}})).modifiedCount!==1) throw Error('Assignment changed. No photo replaced.');
  }
} finally { await client.close(); }
JS
}
account check
photo=$(osascript -e 'POSIX path of (choose file with prompt "Choose your own front-facing photo to save locally for face verification on the shared Nanjungudu test cashier (Deepa). Cancel to leave it unchanged.")')
work=$(mktemp -d "$PWD/enrollments/.cashier.XXXXXX")
trap 'rm -f "$work/input.jpg" "$work/clean.jpg"; rmdir "$work"' EXIT
sips -s format jpeg -Z 720 "$photo" --out "$work/input.jpg" >/dev/null
docker exec -i "$container" /opt/vision/bin/python -c '
import os,sys,cv2,numpy as np
from pathlib import Path
m=Path(os.environ["PHOTO_MODEL_DIR"])
img=cv2.imdecode(np.frombuffer(sys.stdin.buffer.read(),dtype=np.uint8),cv2.IMREAD_COLOR)
if img is None: sys.exit("Choose a readable photo.")
detect=cv2.FaceDetectorYN.create(str(m/"yunet.onnx"),"", (img.shape[1],img.shape[0]))
_,faces=detect.detect(img)
if faces is None or len(faces)!=1: sys.exit("Choose a clear photo with exactly one face.")
sys.stdout.buffer.write(cv2.imencode(".jpg",img)[1].tobytes())
' < "$work/input.jpg" > "$work/clean.jpg"
[[ -s "$work/clean.jpg" ]]
key="nan-$(uuidgen | tr -d '-' | tr 'A-F' 'a-f')"
# The parent is private to the laptop user. Docker reads the reference through its read-only bind mount.
[[ "$(stat -f '%Lp' .)" == 700 ]]
chmod 644 "$work/clean.jpg"
ln "$work/clean.jpg" "enrollments/$key.jpg"
account "$key"
print 'Photo enrolled for syn-nan-deepa-kulkarni. Sign in again as Cashier and reopen the same paid receipt.'

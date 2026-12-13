#!/bin/sh
# Starts SeaweedFS as a single-node S3-compatible server (port 8333).
# Credentials come from S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY.
set -e
cat > /tmp/s3.json <<JSON
{
  "identities": [
    {
      "name": "docmind",
      "credentials": [{ "accessKey": "${S3_ACCESS_KEY_ID}", "secretKey": "${S3_SECRET_ACCESS_KEY}" }],
      "actions": ["Admin", "Read", "Write", "List", "Tagging"]
    }
  ]
}
JSON
mkdir -p /data
exec weed server -dir=/data -s3 -s3.port=8333 -s3.config=/tmp/s3.json -volume.max=0 -master.volumeSizeLimitMB=1024

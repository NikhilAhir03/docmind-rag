<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * Creates the upload bucket if it doesn't exist yet. Runs on container start,
 * so any S3-compatible server works without extra setup tools.
 */
class EnsureStorageBucket extends Command
{
    protected $signature = 'storage:ensure-bucket {--attempts=30 : How many times to try while the storage server starts}';

    protected $description = 'Create the S3 upload bucket if it is missing';

    public function handle(): int
    {
        $diskName = config('filesystems.default');

        if (config("filesystems.disks.{$diskName}.driver") !== 's3') {
            $this->info("Default disk '{$diskName}' is not S3; nothing to do.");

            return self::SUCCESS;
        }

        $bucket = config("filesystems.disks.{$diskName}.bucket");
        $attempts = max(1, (int) $this->option('attempts'));

        for ($i = 1; $i <= $attempts; $i++) {
            try {
                /** @var \Illuminate\Filesystem\AwsS3V3Adapter $disk */
                $disk = Storage::disk($diskName);
                $client = $disk->getClient();

                if ($client->doesBucketExistV2($bucket)) {
                    $this->info("Bucket '{$bucket}' exists.");
                } else {
                    $client->createBucket(['Bucket' => $bucket]);
                    $this->info("Created bucket '{$bucket}'.");
                }

                return self::SUCCESS;
            } catch (Throwable $e) {
                $this->warn("Storage not ready (attempt {$i}/{$attempts}): {$e->getMessage()}");
                if ($i < $attempts) {
                    sleep(2);
                }
            }
        }

        $this->error("Could not reach S3 bucket '{$bucket}'.");

        return self::FAILURE;
    }
}
